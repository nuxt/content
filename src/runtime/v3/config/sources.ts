import { resolve } from 'node:path'
import picomatch from 'picomatch'
import fsSource from 'comark-content/sources/fs'
import forgeSource from 'comark-content/sources/forge'
import { github } from 'forges/github'
import type { Source, JsonSchema } from 'comark-content'
import type { ResolvedContentCollections, ResolvedSourceDescriptor } from './types'

/** Build one Comark source per resolved collection, keyed by collection name. */
export function createContentConfigSources(collections: ResolvedContentCollections): Record<string, CollectionSource> {
  const sources: Record<string, CollectionSource> = {}
  for (const [name, { type, schema, sources: descriptors }] of Object.entries(collections)) {
    let source: PrefixedSource
    // A collection maps to a single named source; multiple v3 descriptors are
    // merged into one so they stay queryable under the collection name.
    if (descriptors.length === 1) {
      source = toSource(descriptors[0]!, schema)
    }
    else {
      const children = descriptors.map(descriptor => toSource(descriptor))
      const merged = mergeSources(children, schema)
      // `merge` carries no prefix of its own; adopt the first descriptor's.
      const prefix = descriptors.map(descriptor => descriptor.prefix).find(Boolean)
      source = prefix ? { ...merged, prefix } : merged
    }
    sources[name] = { ...source, collectionType: type }
  }
  return sources
}

/** A source whose files can carry different prefixes, like a merged collection. */
export interface PrefixedSource extends Source {
  /** The prefix of the source that serves `key`. */
  prefixOf?: (key: string) => Promise<string | undefined>
}

/** A collection's source, tagged with the v3 collection `type` that `file-meta` copies to `meta.collectionType`. */
export interface CollectionSource extends PrefixedSource {
  collectionType?: 'page' | 'data'
}

/**
 * Combine several sources behind one surface (replaces the removed
 * `comark-content/sources/merge` factory).
 *
 * Keys from each child are returned as-is. On conflict the first child wins for
 * `getItem` / `getItemRaw` (mirrors hub path-collision behaviour).
 */
function mergeSources(children: Source[], schema?: JsonSchema): PrefixedSource {
  async function locate(key: string): Promise<{ child: Source, childKey: string } | undefined> {
    for (const child of children) {
      const keys = await child.keys()
      if (keys.includes(key)) {
        return { child, childKey: key }
      }
    }
    return undefined
  }

  return {
    ...(schema ? { schema } : {}),
    async keys() {
      const seen = new Set<string>()
      const all: string[] = []
      for (const child of children) {
        for (const key of await child.keys()) {
          if (seen.has(key)) continue
          seen.add(key)
          all.push(key)
        }
      }
      return all
    },
    async getItem(key: string) {
      const hit = await locate(key)
      if (!hit) return null as unknown as string
      return hit.child.getItem(hit.childKey)
    },
    async getItemRaw(key: string) {
      const hit = await locate(key)
      if (!hit) return null
      return hit.child.getItemRaw?.(hit.childKey)
    },
    async prefixOf(key: string) {
      return (await locate(key))?.child.prefix
    },
    watch: children.some(c => c.watch)
      ? async (cb) => {
        // Child `watch()` may resolve its unwatch function asynchronously.
        const stops = await Promise.all(children.map((child) => {
          if (!child.watch) return () => {}
          return child.watch((event, key) => cb(event, key))
        }))
        return () => stops.forEach(stop => stop())
      }
      : undefined,
  }
}

function toSource(descriptor: ResolvedSourceDescriptor, schema?: JsonSchema): Source {
  const base = splitGlob(descriptor.include)
  const remainder = globRemainder(descriptor.include, base)
  const rebasedExclude = rebaseExclude(descriptor.exclude, base)
  // Our zod → JSON Schema conversion is approximate; the schema drives types and
  // query columns. Runtime validation is opt-in via the schema-validation plugin.
  const schemaOptions = schema ? { schema } : {}

  if (descriptor.repository) {
    const { repo, branch, dir } = parseRepository(descriptor.repository)
    return filterSource(forgeSource({
      provider: github(),
      repo,
      ...(branch ? { ref: branch } : {}),
      path: [dir, base].filter(Boolean).join('/'),
      prefix: descriptor.prefix,
      exclude: rebasedExclude,
      ...schemaOptions,
    }), remainder)
  }

  return filterSource(fsSource(resolve(descriptor.cwd!, base), {
    prefix: descriptor.prefix,
    exclude: rebasedExclude,
    ...schemaOptions,
  }), remainder)
}

/**
 * Narrow `source` to the keys matching `pattern` (relative to the source base).
 * The source lists its base recursively, so without this a v3 `docs/*.md` would
 * serve, and publish, every file under `docs/`. Every read path is filtered, not
 * only the listing, so a direct key lookup cannot reach a file outside the glob.
 */
export function filterSource<T extends Source>(source: T, pattern: string | undefined): T {
  if (!pattern) {
    return source
  }
  // `dot: true` matches v3, which globbed with tinyglobby's `dot: true`.
  const matches = picomatch(pattern, { dot: true })
  const { keys, entries, getItem, getItemRaw, watch, withRef } = source
  return {
    ...source,
    keys: async () => (await keys()).filter(key => matches(key)),
    ...(entries ? { entries: async () => (await entries()).filter(entry => matches(entry.key)) } : {}),
    getItem: async (key: string) => (matches(key) ? getItem(key) : null as unknown as string),
    getItemRaw: async (key: string) => (matches(key) ? getItemRaw(key) : null),
    ...(watch ? { watch: (callback: Parameters<typeof watch>[0]) => watch((event, key) => matches(key) && callback(event, key)) } : {}),
    ...(withRef ? { withRef: (ref: string) => filterSource(withRef(ref), pattern) } : {}),
  }
}

export const GLOB_CHARS = /[*?{}[\]()!]/

/**
 * Split an `include` glob into its static directory (used as the source base).
 * `docs/**\/*` → base `docs`; `index.yml` → base `index.yml` (a single-file
 * source, which the `fs` factory detects on its own).
 *
 * The source lists the base recursively; {@link globRemainder} gives the rest of
 * the pattern, which {@link filterSource} enforces on top of it.
 */
export function splitGlob(pattern: string): string {
  const segments = pattern.split('/')
  const staticSegments: string[] = []
  for (const segment of segments) {
    if (GLOB_CHARS.test(segment)) {
      break
    }
    staticSegments.push(segment)
  }
  return staticSegments.join('/')
}

/** The part of `pattern` after its static `base`, or `undefined` when the pattern has no glob. */
export function globRemainder(pattern: string, base: string): string | undefined {
  if (pattern === base) {
    return undefined
  }
  return base ? pattern.slice(base.length + 1) : pattern
}

/** Rewrite v3 excludes (relative to the include root) to be relative to `base`. */
function rebaseExclude(exclude: string[] | undefined, base: string): string[] | undefined {
  if (!exclude?.length) {
    return undefined
  }
  if (!base) {
    return exclude
  }
  const stripPrefix = `${base}/`
  return exclude.map(pattern => (pattern.startsWith(stripPrefix) ? pattern.slice(stripPrefix.length) : pattern))
}

/** Parse a `github.com/<owner>/<repo>[/tree/<branch>[/<dir>]]` URL. */
function parseRepository(url: string): { repo: string, branch?: string, dir: string } {
  const match = url.match(/github\.com[/:]([^/]+)\/([^/]+?)(?:\.git)?(?:\/tree\/([^/]+)(?:\/(.+))?)?\/?$/)
  if (!match) {
    throw new Error(`Unsupported content source repository: ${url}`)
  }
  const [, owner, name, branch, dir] = match
  return { repo: `${owner}/${name}`, branch, dir: dir ?? '' }
}
