import { comarkContent, contentHub, type AnyComarkContent, type CacheArtifact, type ContentHub, type ContentOptions, type ContentSource } from 'comark-content'
import { withSnapshot } from 'comark-content/sources/snapshot'
import type { ComarkPlugin } from 'comark'
import toc from 'comark/plugins/toc'
import titleDescription from 'comark/plugins/title-description'
import headingLinks from 'comark/plugins/heading-links'
import externalLinks from 'comark/plugins/external-links'
import footnotes from 'comark/plugins/footnotes'
import emoji from 'comark/plugins/emoji'
import binding from 'comark/plugins/binding'
import { highlight } from '#content/highlight'
import { CONTENT_BASE_PATH, LIVE } from '../shared/constants'
import { instancesOf, type ContentSurface } from '../shared/instances'
import type { LiveMark, LiveOptions } from './live'

export type { ContentSurface }
export { lastCommit } from './commits'
export { resolveLiveContent, revalidateLiveContent, type ContentRevalidation, type LiveOptions, type LiveRef } from './live'

interface NuxtContentOptions extends Omit<ContentOptions, 'source' | 'plugins'> {
  /**
   * One source for a single Content instance (name defaults to `default`),
   * or a map of named sources composed through `contentHub()`.
   */
  source?: ContentSource
  sources?: Record<string, ContentSource>
  plugins?: ContentOptions['plugins']
  /**
   * Optional per-instance name when using a single `source`.
   * @default 'default'
   */
  name?: string
  /** Serve the content at a commit chosen at runtime. Needs sources with `withRef()`, such as `forge()`. */
  live?: LiveOptions
}

function snapshotLoaders(name: string) {
  // Prerendered artifacts are copied to server assets in both modes: the server
  // never requests them, since on serverless platforms public files only live on
  // the CDN and the request would reach the handler waiting for them.
  // While prerendering they don't exist yet: fall back to the origin source so
  // the handler can produce them.
  // `useStorage` is imported explicitly, since Nitro doesn't auto-import in an installed module,
  // and dynamically, since this file is also loaded in the module process, without Nitro's runtime.
  // `#content/storage` is the host Nitro's own: `#imports` or `nitropack` would put Nuxt 5's Nitro v2 compatibility layer on this file.
  const storage = async () => {
    const { useStorage } = await import('#content/storage')
    return useStorage('assets:content')
  }
  return {
    loadSnapshot: async () => {
      if (import.meta.prerender) return null
      return (await storage()).getItem(`${name}/snapshot.json`) as Promise<CacheArtifact | null>
    },
    loadManifest: async () => {
      if (import.meta.prerender) return null
      // Per-instance manifest: the merged hub manifest lists other instances'
      // items too, which hides this instance's documents once applied.
      return (await storage()).getItem(`${name}/manifest.json`) as Promise<CacheArtifact | null>
    },
  }
}

function wrapSource(source: ContentSource, name: string): ContentSource {
  // Already a parsed/snapshot source — leave it alone.
  if (source && typeof source === 'object' && 'parsed' in source && (source as { parsed?: boolean }).parsed) {
    return source
  }

  const { loadSnapshot, loadManifest } = snapshotLoaders(name)
  return withSnapshot(source as Parameters<typeof withSnapshot>[0], loadSnapshot, loadManifest)
}

function createInstance(name: string, source: ContentSource, options: NuxtContentOptions) {
  const { sources: _sources, source: _source, name: _name, live: _live, ...rest } = options

  return comarkContent(name, {
    ...rest,
    markdown: withDefaultPlugins(rest.markdown),
    basePath: CONTENT_BASE_PATH,
    source: wrapSource(source, name),
  })
}

/**
 * Append the default Comark plugins (`toc`, configured through
 * `content.build.markdown.toc`, `title-description`, `heading-links`, configured through
 * `content.renderer.anchorLinks`, `external-links`, `footnotes`, `emoji` and `binding`)
 * and the Shiki plugin configured through `content.build.markdown.highlight`. A plugin
 * the user already registered under the same name is kept instead.
 */
function withDefaultPlugins(markdown: ContentOptions['markdown']): ContentOptions['markdown'] {
  const userPlugins = markdown?.plugins ?? []
  // `headings` is the deprecated name of `title-description`.
  const userNames = new Set(userPlugins.map(({ name }) => name === 'headings' ? 'title-description' : name))
  const anchorLinks = import.meta.content.anchorLinks
  const defaults = [
    toc(import.meta.content.toc),
    titleDescription(),
    anchorLinks.length ? headingLinks({ tags: anchorLinks }) : undefined,
    externalLinks(),
    // After `toc` and `heading-links`, so the `Footnotes` heading it appends isn't in the TOC.
    footnotes(),
    emoji(),
    binding(),
    highlight,
  ].filter((plugin): plugin is ComarkPlugin => !!plugin && !userNames.has(plugin.name))
  return { ...markdown, plugins: [...userPlugins, ...defaults] }
}

/**
 * Create the Nuxt Content of the server, backed by comark-content.
 *
 * Pass a single `source` for one instance, or `sources` for several named
 * instances composed with `contentHub()`. Production cold starts hydrate from
 * the prerendered snapshot via `withSnapshot()`.
 */
export function createNuxtContent(options: NuxtContentOptions & { sources: Record<string, ContentSource> }): ContentHub<any>
export function createNuxtContent(options: NuxtContentOptions & { source: ContentSource, sources?: undefined }): AnyComarkContent
export function createNuxtContent(options: NuxtContentOptions): ContentSurface
export function createNuxtContent(options: NuxtContentOptions): ContentSurface {
  if (options.sources && Object.keys(options.sources).length > 0) {
    const instances = Object.entries(options.sources).map(([name, source]) =>
      createInstance(name, source, options),
    )
    return withLive(contentHub(instances, { basePath: CONTENT_BASE_PATH }), options)
  }

  if (!options.source) {
    throw new Error('createNuxtContent: pass `source` or `sources`.')
  }

  return withLive(createInstance(options.name ?? 'default', options.source, options), options)
}

/** Check `live` and mark `content` with it. `live.ts` creates its state on the first call, so this file doesn't import it. */
function withLive(content: ContentSurface, { live, cache }: NuxtContentOptions): ContentSurface {
  if (!live) return content
  const instances = instancesOf(content)
  // `fs()` and `unstorage()` have no `withRef()`.
  const unpinnable = instances.filter(instance => typeof instance.getSource()?.withRef !== 'function').map(instance => instance.name)
  if (unpinnable.length) {
    throw new Error(`createNuxtContent: \`live\` needs sources that can be pinned to a commit, such as \`forge()\` or a source with \`withRef()\`. ${unpinnable.map(name => `\`${name}\``).join(', ')} can't.`)
  }
  const { ref } = live
  const missing = typeof ref === 'function' ? [] : instances.map(instance => instance.name).filter(name => typeof ref?.[name] !== 'function')
  if (!ref || missing.length) {
    throw new Error(`createNuxtContent: \`live.ref\` needs a function returning the commit to serve${missing.length ? `, and has none for ${missing.map(name => `\`${name}\``).join(', ')}` : ''}.`)
  }
  Object.defineProperty(content, LIVE, { value: { options: live, cache, loadManifest: name => snapshotLoaders(name).loadManifest() } satisfies LiveMark })
  return content
}
