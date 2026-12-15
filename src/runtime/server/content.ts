import { comarkContent, contentHub, type AnyComarkContent, type CacheArtifact, type ContentHub, type ContentOptions, type ContentSource } from 'comark-content'
import { withSnapshot } from 'comark-content/sources/snapshot'
import { autoCloseMarkdown, type AutoCloseFunction, type ComarkPlugin, type ParserOptions } from 'comark'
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
import type { ContentSurface } from '../shared/instances'

export type { ContentSurface }

/**
 * comark-content's `markdown` options, plus the Comark `ParserOptions` it accepted before 0.8:
 * a boolean `autoClose`, `registerDefaultPlugins` and `linkify`.
 */
type MarkdownOptions = Omit<NonNullable<ContentOptions['markdown']>, 'autoClose'> & Pick<ParserOptions, 'autoClose' | 'registerDefaultPlugins' | 'linkify'>

interface NuxtContentOptions extends Omit<ContentOptions, 'source' | 'plugins' | 'markdown'> {
  /**
   * One source for a single Content instance (name defaults to `default`),
   * or a map of named sources composed through `contentHub()`.
   */
  source?: ContentSource
  sources?: Record<string, ContentSource>
  plugins?: ContentOptions['plugins']
  markdown?: MarkdownOptions
  /**
   * Optional per-instance name when using a single `source`.
   * @default 'default'
   */
  name?: string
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

// Tags whose only use in content is running script or hijacking the page.
// `template` stays allowed: Comark uses it for component slots.
const UNSAFE_TAGS = ['script', 'style', 'iframe', 'frame', 'frameset', 'object', 'embed', 'base', 'meta']

function createInstance(name: string, source: ContentSource, options: NuxtContentOptions) {
  const { sources: _sources, source: _source, name: _name, ...rest } = options

  const instance = comarkContent(name, {
    ...rest,
    // The build reads its sources fresh into memory, without touching cached data.
    cache: import.meta.prerender ? undefined : rest.cache,
    markdown: withDefaultPlugins(rest.markdown),
    basePath: CONTENT_BASE_PATH,
    source: wrapSource(source, name),
  })
  // A source following a branch is prerendered at the commit the module read, not at the branch's current head.
  // `hasOwn`: instance names such as `toString` would match inherited keys, and `__proto__` stays unpinned.
  return import.meta.prerender && Object.hasOwn(import.meta.content.refs, name) ? instance.withRef(import.meta.content.refs[name]!) : instance
}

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
  const { autoClose, registerDefaultPlugins, linkify: linkifyOption, ...rest } = markdown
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
  const plugins = [...syntax, ...userPlugins, ...defaults, ...sanitize]
  return { ...rest, plugins, autoClose: autoClose === true ? autoCloser(plugins) : autoClose || undefined }
}

/** The auto-closer Comark's parser builds for `autoClose: true`, which comark-content's core parser no longer builds. */
function autoCloser(plugins: ComarkPlugin<any, any>[]): AutoCloseFunction {
  const has = (name: string) => plugins.some(plugin => plugin.name === name)
  const pluginOptions = Object.assign({}, ...plugins.map(plugin => plugin.autoClose))
  return (markdown, streaming) => autoCloseMarkdown(markdown, {
    ...pluginOptions,
    // comark-content always installs `frontmatter`.
    frontmatter: streaming === true,
    syntax: has('components'),
    attributes: has('components') || has('attributes'),
    math: has('math'),
    dropTrailingOpeners: streaming === true,
  })
}

/**
 * Create the Nuxt Content of the server, backed by comark-content.
 *
 * Pass a single `source` for one instance, or `sources` for several named
 * instances composed with `contentHub()`. Production cold starts hydrate from
 * the prerendered snapshot via `withSnapshot()`.
 */
export function createNuxtContent(options: NuxtContentOptions & { sources: Record<string, ContentSource>, source?: undefined }): ContentHub<any>
export function createNuxtContent(options: NuxtContentOptions & { source: ContentSource, sources?: undefined }): AnyComarkContent
export function createNuxtContent(options: NuxtContentOptions): ContentSurface
export function createNuxtContent(options: NuxtContentOptions): ContentSurface {
  if (options.sources && Object.keys(options.sources).length > 0) {
    const instances = Object.entries(options.sources).map(([name, source]) =>
      createInstance(name, source, options),
    )
    return contentHub(instances, { basePath: CONTENT_BASE_PATH })
  }

  if (!options.source) {
    throw new Error('createNuxtContent: pass `source` or `sources`.')
  }

  return createInstance(options.name ?? 'default', options.source, options)
}
