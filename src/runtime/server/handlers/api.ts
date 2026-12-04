import { defineEventHandler } from 'nuxt/server'
import { content } from '#content/server'
import type { ContentSurface } from '../../shared/instances'

export default defineEventHandler(event => (content as ContentSurface).handler(event.req))
