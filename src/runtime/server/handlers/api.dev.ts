import { defineEventHandler } from 'nuxt/server'
import { content } from '#content/server'
import { DEV_BASE_PATH } from '../../shared/constants'
import type { ContentSurface } from '../../shared/instances'

export default defineEventHandler(async (event) => {
  const optionsString = (globalThis as { _importMeta_?: { env?: Record<string, string | undefined> } })._importMeta_?.env?.NUXT_VITE_NODE_OPTIONS
  if (optionsString) {
    const options = JSON.parse(optionsString)
    if (options.baseURL) {
      // Nitro 3 has no global `$fetch`.
      return fetch(new URL(`${DEV_BASE_PATH}${event.url.pathname}${event.url.search}`, options.baseURL))
    }
  }

  return (content as ContentSurface).handler(event.req)
})
