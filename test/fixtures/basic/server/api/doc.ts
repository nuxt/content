import { defineEventHandler, getQuery } from 'nuxt/server'

// Reads through the Nitro `content` instance, not the `/__nuxt_content` handler proxied to the module process.
export default defineEventHandler(async (event) => {
  const doc = await content.get(String(getQuery(event).path))
  return { title: doc?.meta.title ?? null }
})
