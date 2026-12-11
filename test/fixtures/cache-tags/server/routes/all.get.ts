import { defineEventHandler } from 'nuxt/server'
import { content } from '../content'

// Exceeds the 128-tag limit: each missed `get()` still emits its path tag.
export default defineEventHandler(async () => {
  const pages = await Promise.all(['/guide', ...Array.from({ length: 200 }, (_, index) => `/page-${index}`)].map(path => content.get(path)))
  return pages.flatMap(page => page ? [page.data.title] : []).join('\n')
})
