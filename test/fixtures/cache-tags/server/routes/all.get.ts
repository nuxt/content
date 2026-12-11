import { defineEventHandler } from 'nuxt/server'
import { content } from '../content'

// Reads more documents than a response can carry tags for, as `llms-full.txt` does on a large site.
export default defineEventHandler(async () => {
  const pages = await Promise.all(['/guide', ...Array.from({ length: 200 }, (_, index) => `/page-${index}`)].map(path => content.get(path)))
  return pages.filter(Boolean).map(page => page!.data.title).join('\n')
})
