import { defineEventHandler } from 'nuxt/server'
import { content } from '#content/server'
import type { ContentSurface } from '../../shared/instances'
import { resolveLiveContent } from '../live'

// Used instead of `api.ts` when `content` is live, so other builds don't bundle `live.ts`.
export default defineEventHandler(async event => (await resolveLiveContent(content as ContentSurface)).handler(event.req))
