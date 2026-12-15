import { defineEventHandler, readBody } from 'nuxt/server'
import { content } from '#content/server'
import { heads } from '../forge'

// Move a repository's head and refresh, as a push webhook does.
export default defineEventHandler(async (event) => {
  const { repo = 'acme/docs', head } = await readBody<{ repo?: string, head: string }>(event)
  heads[repo] = head
  return content.refresh()
})
