import { defineEventHandler } from 'nuxt/server'

// A redirect that reads content: `Response.redirect()` has immutable headers.
export default defineEventHandler(async () => {
  await content.get('/')
  return Response.redirect('http://localhost/', 302)
})
