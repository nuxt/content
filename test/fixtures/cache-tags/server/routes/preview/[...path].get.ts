import { defineEventHandler, getRouterParam } from 'nuxt/server'
import { content } from '../../content'

export default defineEventHandler(async event => (await content.withRef('c1').get(`/${getRouterParam(event, 'path') ?? ''}`))?.data.title)
