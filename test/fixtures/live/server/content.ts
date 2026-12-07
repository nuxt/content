import { createNuxtContent } from '@nuxt/content/server'
import forge, { lastCommit } from 'comark-content/sources/forge'
import { fileDriver } from './cache'
import { head, provider } from './forge'

const site = forge({ provider, repo: 'acme/site', ref: head('acme/site'), path: 'content' })
const docs = forge({
  provider,
  repo: 'acme/docs',
  ref: lastCommit('main'),
  path: 'docs',
  prefix: '/docs',
  schema: { type: 'object', properties: { title: { type: 'string' }, badge: { type: 'string' } } },
})

export const content = createNuxtContent({
  sources: { site, docs },
  cache: process.env.LIVE_CACHE_DIR ? { driver: fileDriver(process.env.LIVE_CACHE_DIR) } : undefined,
  follow: { maxAge: 0, ttl: Number(process.env.LIVE_TTL || 3_600_000) },
})
