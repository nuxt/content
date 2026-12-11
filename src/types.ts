import type { HighlightOptions } from './build/highlight'
import type { AnchorLinksOptions } from './build/anchor-links'
import type { TocOptions } from './build/toc'
import type { NuxtRequestEvent } from 'nuxt/schema'
import type { ServerHookResult } from 'nuxt/server'

export type { HighlightOptions, TocOptions }

declare module 'nuxt/schema' {
  interface NuxtServerHooks {
    /** With `content.cacheTags`, the tags of a response that read content, before they are applied. Edit `tags` in place. */
    'content:cache-tags': (tags: string[], extra: { event: NuxtRequestEvent }) => ServerHookResult
  }
}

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
   * Tag each server response with the `read:after` tags of the content it read, including reads made through `/__nuxt_content` while rendering a page.
   * Purge the `tags` that `content.refresh()` returns after a push.
   * - On Vercel, the tags go to `addCacheTag()`. Set `header` for other hosts, such as `Netlify-Cache-Tag` or `Cache-Tag`.
   * - More than 128 tags, or one longer than 256 bytes, become `content` and `content:query`: a refresh that changes a document returns `content:query`, and one without a baseline `content`.
   * - Edit them in the `content:cache-tags` server hook of `useServerHooks()`.
   * - Production only: in dev, `/__nuxt_content` reads in the module process.
   * @default false
   */
  cacheTags?: boolean | {
    /** A response header to set to the comma-separated tags. */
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
