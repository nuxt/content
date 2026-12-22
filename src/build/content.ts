import { createContent, createContentHub, isParsedSource } from 'comark-content'
import type { AnyComarkContent, ContentSource, Manifest, ParsedSnapshot } from 'comark-content'
import { createJiti } from 'jiti'
import { instancesOf, isHub, type ContentSurface } from '../runtime/shared/instances'

/** Import a server content entry in the module process, with the `import.meta.*` values and aliases Nitro gives it. */
export async function importContent(filename: string, options: { defines: Record<string, unknown>, alias: Record<string, string> }): Promise<ContentSurface> {
  const babelJiti = createJiti(import.meta.url)
  const jiti = createJiti(import.meta.url, {
    tryNative: false,
    moduleCache: false,
    fsCache: false,
    alias: options.alias,
    transform: (opts) => {
      const source = Object.entries(options.defines).reduce((source, [key, value]) => source.replaceAll(key, JSON.stringify(value)), opts.source)
      return { code: babelJiti.transform({ ...opts, source }) }
    },
  })
  const mod = await jiti.import(filename) as Record<string, unknown>

  // Prefer a dedicated export, then common aliases.
  const content = (mod.content ?? mod.default ?? mod.hub) as ContentSurface | undefined
  if (!content || typeof content !== 'object') {
    throw new Error(`No content export found in ${filename}. Export \`content\` from your server content file.`)
  }
  return content
}

// The module process reads before any snapshot exists, and `withSnapshot()` loaders need Nitro's `#imports`.
function withoutSnapshot(source: ContentSource | undefined): ContentSource | undefined {
  if (source && isParsedSource(source) && source.__fromArtifact && source.origin) return source.origin
  return source
}

/** A copy of `content` reading its sources directly, with a fresh in-memory cache and every instance sharing the extra `plugins`. */
export function cloneContent(content: ContentSurface, overrides: { basePath: string, plugins: NonNullable<AnyComarkContent['options']['plugins']> }): ContentSurface {
  const clone = (instance: AnyComarkContent) => createContent(instance.name, {
    ...instance.options,
    source: withoutSnapshot(instance.options.source),
    cache: undefined,
    basePath: overrides.basePath,
    plugins: [
      ...(instance.options.plugins ?? []),
      ...overrides.plugins,
    ],
  })
  return isHub(content) ? createContentHub(content.instances.map(clone), { basePath: overrides.basePath }) : clone(content)
}

interface InstanceContent {
  manifest: Manifest
  items: ParsedSnapshot['items']
}

/** Every instance's content, keyed by instance name. Each entry rejects on its own when its source can't be read. */
export type ContentReader = () => Promise<Map<string, Promise<InstanceContent>>>

/**
 * Read every instance fully from its source, once.
 * Types and components both need it on build; reading for each would parse every source twice.
 */
export function createContentReader(content: ContentSurface): ContentReader {
  let reads: Map<string, Promise<InstanceContent>> | undefined
  return async () => {
    reads ||= new Map(instancesOf(content).map((instance) => {
      const read = (async () => {
        // Full and forced: the manifest and the snapshot are then served from memory.
        await instance.init({ partial: false, ignoreCache: true })
        return { manifest: await instance.manifest(), items: (await instance.snapshot()).items }
      })()
      // Handled by each consumer; don't report an unhandled rejection before one awaits it.
      read.catch(() => {})
      return [instance.name, read]
    }))
    return reads
  }
}
