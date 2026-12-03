import { dirname, isAbsolute, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createJiti } from 'jiti'
import { toComarkSchema, withPageDefaults, zShim } from './schema'
import { GLOB_CHARS, splitGlob } from './sources'
import type { ResolvedContentCollections, ResolvedSourceDescriptor, SourceDescriptor } from './types'

/**
 * Evaluate a v3 `content.config.ts` and resolve its collections into
 * serializable descriptors (see {@link ResolvedContentCollection}). Collections
 * without a source are skipped.
 */
export function resolveContentConfigCollections(
  configPath: string,
  options: { cwd?: string | URL } = {},
): ResolvedContentCollections {
  const absConfigPath = resolveConfigPath(configPath, options.cwd)
  const rootDir = dirname(absConfigPath)
  const config = importContentConfig(rootDir, absConfigPath)

  const collections: ResolvedContentCollections = {}
  for (const [name, collection] of Object.entries(config.collections ?? {})) {
    const descriptors = normalizeSource(collection.source)
    if (!descriptors.length) {
      continue
    }
    const userSchema = toComarkSchema(collection.schema)
    // `page` collections gain v3's default meta fields (title/description/…);
    // `data` collections keep only their own schema.
    const schema = collection.type === 'page' ? withPageDefaults(userSchema) : userSchema
    collections[name] = {
      type: collection.type === 'data' ? 'data' : 'page',
      ...(schema ? { schema } : {}),
      sources: descriptors.map(descriptor => resolveDescriptor(descriptor, rootDir)),
    }
  }
  return collections
}

interface ContentCollection {
  type?: 'page' | 'data'
  source?: string | SourceDescriptor | Array<string | SourceDescriptor>
  schema?: unknown
}

interface ContentConfig {
  collections?: Record<string, ContentCollection>
}

function normalizeSource(source: ContentCollection['source']): SourceDescriptor[] {
  if (!source) {
    return []
  }
  const list = Array.isArray(source) ? source : [source]
  return list.map(entry => (typeof entry === 'string' ? { include: entry } : entry))
}

/**
 * Resolve `configPath` to an absolute filesystem path. Mirrors the `cwd`
 * handling of Comark's `fs` source: a `URL`/`file://` `cwd` (such as
 * `import.meta.url`) resolves the path file-relative, otherwise it resolves
 * against the `cwd` directory (or `process.cwd()`).
 */
function resolveConfigPath(configPath: string, cwd?: string | URL): string {
  if (configPath.startsWith('file://')) {
    return fileURLToPath(configPath)
  }
  if (isAbsolute(configPath)) {
    return configPath
  }
  if (cwd instanceof URL || (typeof cwd === 'string' && cwd.startsWith('file://'))) {
    return fileURLToPath(new URL(configPath, cwd))
  }
  return resolve(cwd ?? process.cwd(), configPath)
}

/**
 * Resolve a local descriptor's `cwd` against the config's root directory,
 * falling back to the v3 default content directory (`<rootDir>/content`).
 */
function resolveDescriptor(descriptor: SourceDescriptor, rootDir: string): ResolvedSourceDescriptor {
  if (descriptor.repository) {
    return descriptor
  }
  const cwd = descriptor.cwd
    ? (isAbsolute(descriptor.cwd) ? descriptor.cwd : resolve(rootDir, descriptor.cwd))
    : join(rootDir, 'content')
  // An explicit prefix always wins, even an empty one: v3's `prefix: ''` strips
  // the source directory, so `en/index.md` is served at `/` rather than `/en`.
  const prefix = descriptor.prefix ?? singleFilePrefix(descriptor.include) ?? directoryPrefix(descriptor.include)
  return { ...descriptor, cwd, ...(prefix !== undefined ? { prefix } : {}) }
}

/**
 * v3 keeps the source directory in the document path: `source: 'blog/**'` serves
 * `content/blog/a.md` at `/blog/a`, not `/a`. Comark only sees the directory it
 * is pointed at, so the static part of the include becomes the prefix.
 */
function directoryPrefix(include: string): string | undefined {
  const base = splitGlob(include)
  // A single file (`docs/a.md`) is handled by `singleFilePrefix`; a bare glob has no directory.
  // Only the last part of a glob-less include can be a file: `1.docs/**` is a directory.
  if (!base || (base === include && base.includes('.'))) return undefined
  return toPathPrefix(base)
}

/**
 * v3 derives a single-file source's path from its full include path
 * (`en/index.md` → `/en`), while Comark's single-file `fs` source only sees the
 * file itself (`/`). Keep the directory as the prefix so paths match v3.
 */
function singleFilePrefix(include: string): string | undefined {
  if (GLOB_CHARS.test(include)) {
    return undefined
  }
  const dir = dirname(include)
  return dir === '.' ? undefined : toPathPrefix(dir)
}

/** v3 drops the numbering of directories in paths (`1.docs` → `/docs`), but keeps versions (`1.x`). */
function toPathPrefix(dir: string): string {
  return '/' + dir.split('/').map(part => /^\d+(?:\.\d+)*(?:\.x)?$/.test(part) ? part : part.replace(/^\d+\./, '')).join('/')
}

/**
 * Evaluate the v3 config through jiti. `@nuxt/content` is stubbed with a private
 * shim (installed on `globalThis` for the duration of the load) so the file's
 * `defineContentConfig`/`defineCollection`/`z` imports resolve without pulling
 * in the v3 package. `z` records enough of each schema to convert it later.
 */
function importContentConfig(rootDir: string, configPath: string): ContentConfig {
  const inner = createJiti(import.meta.url)
  const jiti = createJiti(import.meta.url, {
    tryNative: false,
    // Share the running Nuxt's kit instance so configs can call `useNuxt()`.
    nativeModules: ['@nuxt/kit'],
    moduleCache: false,
    fsCache: false,
    transform: (opts) => {
      const code = stubContentImports(opts.source).replace(/import\.meta\.rootDir/g, JSON.stringify(rootDir))
      return { code: inner.transform({ ...opts, source: code }) }
    },
  })

  const globals = globalThis as { [SHIM_KEY]?: unknown }
  const previous = globals[SHIM_KEY]
  globals[SHIM_KEY] = createContentShim()
  try {
    // The callable (CommonJS-style) form loads synchronously, unlike `jiti.import`.
    const mod = jiti(configPath) as { default: ContentConfig }
    return mod.default
  }
  finally {
    // Restore whatever was there (`undefined` when nothing) — no nested load relies on it.
    globals[SHIM_KEY] = previous
  }
}

const SHIM_KEY = '__nuxtContentShim' as const

/** Rewrite `import { … } from '@nuxt/content'` to read from the global shim. */
function stubContentImports(source: string): string {
  return source.replace(
    /import\s+(?:type\s+)?\{([^}]*)\}\s+from\s+['"]@nuxt\/content['"];?/g,
    (_match, names: string) => {
      const identifiers = names
        .split(',')
        .map(part => part.trim().split(/\s+as\s+/).pop()!.trim())
        .filter(Boolean)
      return `const { ${identifiers.join(', ')} } = globalThis.${SHIM_KEY};`
    },
  )
}

/**
 * The stand-in for `@nuxt/content`: `defineContentConfig`/`defineCollection` are
 * identity functions, `z` is a recording builder (see {@link zShim}). Any other
 * named export falls back to the `z` builder so unknown imports don't crash.
 */
function createContentShim() {
  const identity = <T>(value: T): T => value
  const known: Record<string, unknown> = { defineContentConfig: identity, defineCollection: identity, z: zShim }
  return new Proxy(known, { get: (target, key) => (key in target ? target[key as string] : zShim) })
}
