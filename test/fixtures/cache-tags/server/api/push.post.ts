import { defineEventHandler, readBody } from 'nuxt/server'
import { content } from '../content'
import { head } from '../forge'

// Move the head and refresh, as a push webhook does, and return the tags to purge.
export default defineEventHandler(async (event) => {
  head.sha = (await readBody<{ head: string }>(event)).head
  return (await content.refresh()).tags
})
