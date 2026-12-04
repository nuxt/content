import { defineEventHandler } from 'nuxt/server'
import { content } from '#content/server'
import { mediaResponse } from '../../shared/media'
import type { ContentSurface } from '../../shared/instances'

export default defineEventHandler(event => mediaResponse(content as ContentSurface, event.req.method, event.url.pathname))
