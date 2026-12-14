import { defineEventHandler } from 'nuxt/server'
import { content } from '#content/server'
import type { ContentSurface } from '../../shared/instances'

export default defineEventHandler(async (event) => {
  const handler = (request: Request) => (content as ContentSurface).handler(request)
  const response = await handler(event.req)
  // The prerender stores a redirect's empty body: follow it to `at/<ref>/…`, so the build keeps that commit's artifact.
  const location = event.req.headers.get('x-nitro-prerender') && response.headers.get('location')
  return location ? handler(new Request(new URL(location, event.req.url))) : response
})
