import { defineEventHandler, getRouterParam } from 'nuxt/server'
import { content } from '../../content'

// A preview reads a pinned commit through `withRef()`.
export default defineEventHandler(async event => (await content.withRef('c1').get(`/${getRouterParam(event, 'path') ?? ''}`))?.data.title)
