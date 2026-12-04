import { defineEventHandler } from 'nuxt/server'
import { content } from '#content/server'
import type { ContentSurface } from '../../shared/instances'
import { resolveLiveContent } from '../live'

export default defineEventHandler(async event => (await resolveLiveContent(content as ContentSurface)).handler(event.req))
