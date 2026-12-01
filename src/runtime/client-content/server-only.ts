import type { ContentClient } from 'comark-content/client'
import { createContentClient } from 'comark-content/client'

// Annotated so the published declaration keeps the `ContentClient` type, as in `hybrid.ts`:
// inferred, it is emitted as `any` and `content.get()` loses the generated content types.
export const content: ContentClient = createContentClient({
  basePath: '/__nuxt_content',
  fetch: (url, options) => {
    if (url === '/__nuxt_content/navigation') {
      // Static builds prerender `navigation.json`, which servers also answer.
      return globalThis.$fetch<any>(`${url}.json`, options)
    }
    if (url.startsWith('/__nuxt_content/get/')) {
      // Static hosts have no route for documents: a 404 is a missing one, which servers answer with `null`.
      return globalThis.$fetch<any>(url, options).catch(error => error.status === 404 ? null : Promise.reject(error))
    }
    return globalThis.$fetch<any>(url, options)
  },
  plugins: import.meta.content.compatibilityVersion === 3 ? (await import('../v3/content-plugins.client')).v3ClientPlugins() : [],
})
