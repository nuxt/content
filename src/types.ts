import type { HighlightOptions } from './build/highlight'
import type { AnchorLinksOptions } from './build/anchor-links'
import type { TocOptions } from './build/toc'
import type { ComarkContent } from 'comark-content'

export type { HighlightOptions, TocOptions }

// An alias, not `export { ComarkContent as ContentInstance }`: the generated `types.d.mts` drops renames.
export type ContentInstance<TMeta = Record<string, unknown>, Name extends string = string> = ComarkContent<TMeta, Name>

export type {
  ContentFile,
  ContentFileMeta,
  ContentListFile,
  ContentPlugin,
  ContentPluginContext,
  ContentClient,
  ContentHooks,
  NavigationItem,
  Manifest,
  Source,
  ContentSource,
  ParsedSource,
  CacheOptions,
  CacheDriver,
  JsonSchema,
  SearchOptions,
  SearchResult,
} from 'comark-content'

// Module options TypeScript interface definition
export interface ModuleOptions {
  watch?: boolean
  /**
   * Legacy Content v3 compatibility layer, to be removed later: the `queryCollection*` composables
   * and the deprecated `<ContentRenderer>` and `<MDC>` components. Set to `4` for a pure v4 app.
   * @default 3
   */
  compatibilityVersion?: 3 | 4
  /**
   * Nuxt Content v3 build options, kept for backward compatibility.
   */
  build?: {
    markdown?: {
      /**
       * Highlight code blocks with Shiki. Requires `shiki` and `@comark/plugin-shiki` to be installed in your project.
       * @see https://content.nuxt.com/docs/getting-started/configuration#highlight
       */
      highlight?: HighlightOptions | boolean
      /**
       * Table of contents generated for each document, exposed as `body.toc`.
       * @see https://content.nuxt.com/docs/getting-started/configuration#toc
       */
      toc?: TocOptions
    }
  }
  /**
   * Nuxt Content v3 renderer options, kept for backward compatibility.
   */
  renderer?: {
    /**
     * Heading levels that link to themselves (`<h2 id="setup"><a href="#setup">`).
     * With Nuxt UI, its `Prose*` heading components add the links, as in v3.
     * @default { h2: true, h3: true, h4: true }
     * @see https://content.nuxt.com/docs/getting-started/configuration#anchorlinks
     */
    anchorLinks?: AnchorLinksOptions
  }
}
