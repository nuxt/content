import { defineEventHandler, readBody } from 'nuxt/server'
import { content } from '../content'
import { heads } from '../forge'

// Move the head of `repo` and refresh each source, as a push webhook does.
export default defineEventHandler(async (event) => {
  const { repo, head, refresh = true } = await readBody<{ repo: string, head: string, refresh?: boolean }>(event)
  heads[repo] = head
  if (!refresh) return {}
  return Object.fromEntries(await Promise.all(content.instances.map(async instance => [instance.name, await instance.refresh()])))
})
