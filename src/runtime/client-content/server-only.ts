import type { ContentClient } from 'comark-content/client'
import { createContentClient } from 'comark-content/client'

// Annotated so the published declaration keeps the `ContentClient` type, as in `hybrid.ts`:
// inferred, it is emitted as `any` and `content.get()` loses the generated content types.
export const content: ContentClient = createContentClient({
  basePath: '/__nuxt_content',
  // Static builds prerender `navigation.json`, which servers also answer.
  // Static hosts have no `/get/` files, so 404 resolves to `null` like a server's missing document.
  fetch: (url, options) => {
    if (url === '/__nuxt_content/navigation') return globalThis.$fetch<any>(`${url}.json`, options)
    return globalThis.$fetch<any>(url, options).catch((error) => {
      if (error.status === 404 && url.startsWith('/__nuxt_content/get/')) return null
      throw error
    })
  },
  plugins: import.meta.content.compatibilityVersion === 3 ? (await import('../v3/content-plugins.client')).v3ClientPlugins() : [],
})
