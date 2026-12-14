import { defineEventHandler } from 'nuxt/server'
import { content } from '#content/server'
import type { ContentSurface } from '../../shared/instances'

const handle = (request: Request) => (content as ContentSurface).handler(request)

export default defineEventHandler(async (event) => {
  const response = await handle(event.req)
  // Set by Nitro on prerender requests, in `nuxt build` and `nuxt generate`.
  const isPrerender = event.req.headers.has('x-nitro-prerender')
  // A source following a branch redirects its snapshot and manifest to `at/<sha>/…`.
  const redirect = response.headers.get('location')
  // The prerender would save the redirect's empty body, so serve it the target file instead.
  if (isPrerender && redirect) {
    return handle(new Request(new URL(redirect, event.req.url)))
  }
  return response
})
