import { defineEventHandler } from 'nuxt/server'
import { content } from '#content/server'
import type { ContentSurface } from '../../shared/instances'
import { resolveContent } from '../live'

export default defineEventHandler(async event => (await resolveContent(content as ContentSurface)).handler(event.req))
