import { createError, defineEventHandler, getRouterParam } from 'nuxt/server'
import { content } from '../../content'

// A page's raw content, served outside the renderer.
export default defineEventHandler(async (event) => {
  const page = await content.get(`/${getRouterParam(event, 'path') ?? ''}`)
  if (!page) throw createError({ status: 404 })
  return page.data.title
})
