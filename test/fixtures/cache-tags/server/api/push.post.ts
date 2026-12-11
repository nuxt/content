import { defineEventHandler, readBody } from 'nuxt/server'
import { content } from '../content'
import { head } from '../forge'

export default defineEventHandler(async (event) => {
  head.sha = (await readBody<{ head: string }>(event)).head
  return (await content.refresh()).tags
})
