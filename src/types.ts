import type { HighlightOptions } from './build/highlight'
import type { AnchorLinksOptions } from './build/anchor-links'
import type { TocOptions } from './build/toc'

export type { HighlightOptions, TocOptions }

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
   * Tag each production response with the `read:after` tags of the content it read, including `/__nuxt_content` sub-requests during SSR.
   * Purge the `tags` returned by `content.refresh()` after a push.
   * - Sends tags to Vercel's `addCacheTag()`, and to `header` when set (such as `Netlify-Cache-Tag` or `Cache-Tag`).
   * - Use `useServerHooks().hook('content:cache-tags', ...)` to edit tags in place.
   * - Collapses to `content` and `content:query` past 128 tags, 256 bytes per tag, or a tag with a comma or a character outside printable ASCII, after the hook (`refresh()` returns `content:query` when a document changes and `content` without a baseline).
   * - Production only: in dev, `/__nuxt_content` reads in the module process.
   * @default false
   */
  cacheTags?: boolean | {
    /** Response header set to the comma-separated tags. */
    header?: string
  }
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
