import { createContent, createContentHub, type AnyComarkContent, type CacheArtifact, type ContentHub, type ContentOptions, type ContentSource } from 'comark-content'
import { withSnapshot } from 'comark-content/sources/snapshot'
import type { ComarkPlugin, ParserOptions } from 'comark'
import toc from 'comark/plugins/toc'
import titleDescription from 'comark/plugins/title-description'
import headingLinks from 'comark/plugins/heading-links'
import externalLinks from 'comark/plugins/external-links'
import footnotes from 'comark/plugins/footnotes'
import emoji from 'comark/plugins/emoji'
import binding from 'comark/plugins/binding'
import linkify from 'comark/plugins/linkify'
import html from 'comark/plugins/html'
import alert from 'comark/plugins/alert'
import taskList from 'comark/plugins/task-list'
import components from 'comark/plugins/components'
import attributes from 'comark/plugins/attributes'
import security from 'comark/plugins/security'
import { highlight } from '#content/highlight'
import { CONTENT_BASE_PATH } from '../shared/constants'

export type { ContentSurface } from '../shared/instances'
export { createRefRegistry } from 'comark-content/server'
export type { RefRegistryOptions } from 'comark-content/server'

/**
 * comark-content's `markdown` options, plus the Comark `ParserOptions` it accepted before 0.8:
 * `registerDefaultPlugins` and `linkify`.
 */
type MarkdownOptions = NonNullable<ContentOptions['markdown']> & Pick<ParserOptions, 'registerDefaultPlugins' | 'linkify'>

interface NuxtContentOptions extends Omit<ContentOptions, 'markdown'> {
  /** @default 'default' */
  name?: string
  source: ContentSource
  markdown?: MarkdownOptions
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
  const load = (kind: 'snapshot' | 'manifest') => async (ref?: string) => {
    if (import.meta.prerender) return null
    const { useStorage } = await import('#content/storage')
    const artifact = await useStorage('assets:content').getItem(`${name}/${kind}.json`) as CacheArtifact | null
    // Build assets are keyed by name alone, so a pinned read needs an explicit match.
    return ref && artifact?.ref !== ref ? null : artifact
  }
  return {
    loadSnapshot: load('snapshot'),
    // The merged hub manifest would hide this instance's documents.
    loadManifest: load('manifest'),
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

// Tags whose only use in content is running script or hijacking the page.
// `template` stays allowed: Comark uses it for component slots.
const UNSAFE_TAGS = ['script', 'style', 'iframe', 'frame', 'frameset', 'object', 'embed', 'base', 'meta']

/**
 * Add the Markdown syntax comark-content's markdown plugin installed before 0.8 (`linkify`,
 * `html`, `alert`, `task-list`, `components` and `attributes`) ahead of the user's plugins,
 * and `security` blocking `UNSAFE_TAGS` after them, unless `registerDefaultPlugins` is `false`
 * (`linkify` follows its own option first). Then append the default Comark plugins (`toc`, configured through
 * `content.build.markdown.toc`, `title-description`, `heading-links`, configured through
 * `content.renderer.anchorLinks`, `external-links`, `footnotes`, `emoji` and `binding`)
 * and the Shiki plugin configured through `content.build.markdown.highlight`. A plugin
 * the user already registered under the same name is kept instead.
 */
function withDefaultPlugins(markdown: MarkdownOptions = {}): ContentOptions['markdown'] {
  const { registerDefaultPlugins, linkify: linkifyOption, ...rest } = markdown
  // The first plugin of each name wins, as Comark's parser deduplicated them before 0.8.
  const userPlugins = (rest.plugins ?? []).filter((plugin, index, all) => all.findIndex(({ name }) => name === plugin.name) === index)
  // `headings` is the deprecated name of `title-description`.
  const userNames = new Set(userPlugins.map(({ name }) => name === 'headings' ? 'title-description' : name))
  const anchorLinks = import.meta.content.anchorLinks
  const keep = (plugin: ComarkPlugin<any, any> | undefined): plugin is ComarkPlugin<any, any> => !!plugin && !userNames.has(plugin.name)
  const registerDefaults = registerDefaultPlugins !== false
  const syntax = [
    (linkifyOption ?? registerDefaults) ? linkify() : undefined,
    ...(registerDefaults ? [html(), alert(), taskList(), components(), attributes()] : []),
  ].filter(keep)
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
  ].filter(keep)
  // comark-content runs `security` last, wherever it is listed.
  const sanitize = registerDefaults ? [security({ blockedTags: UNSAFE_TAGS })].filter(keep) : []
  return { ...rest, plugins: [...syntax, ...userPlugins, ...defaults, ...sanitize] }
}

/** Create one server instance that hydrates from its prerendered snapshot on cold starts. */
export function createNuxtContent({ name = 'default', source, ...options }: NuxtContentOptions): AnyComarkContent {
  if (!source) {
    throw new Error('createNuxtContent: pass `source`. Use `createNuxtContentHub()` for several instances.')
  }

  return createContent(name, {
    ...options,
    // The build reads its sources fresh into memory, without touching cached data.
    cache: import.meta.prerender ? undefined : options.cache,
    markdown: withDefaultPlugins(options.markdown),
    basePath: CONTENT_BASE_PATH,
    source: wrapSource(source, name),
  })
}

/** Serve named instances together at Nuxt Content's API path. */
export function createNuxtContentHub<const T extends readonly AnyComarkContent[]>(instances: T): ContentHub<T> {
  return createContentHub(instances, { basePath: CONTENT_BASE_PATH })
}
