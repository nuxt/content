import { defineEventHandler, readBody } from 'nuxt/server'
import { content } from '#content/server'
import { heads } from '../forge'

export default defineEventHandler(async (event) => {
  const { repo = 'acme/docs', head } = await readBody<{ repo?: string, head: string }>(event)
  heads[repo] = head
  return content.refresh()
})
