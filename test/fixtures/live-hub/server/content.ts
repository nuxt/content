import { createNuxtContent, createNuxtContentHub } from '@nuxt/content/server'
import forge, { lastCommit } from 'comark-content/sources/forge'
import { sharedDriver } from '../../live/server/cache'
import { provider } from '../../live/server/forge'

const cache = { driver: sharedDriver() }
const docs = createNuxtContent({
  name: 'docs',
  source: forge({ provider, repo: 'acme/docs', ref: lastCommit('main'), path: 'docs', prefix: '/docs' }),
  cache,
})
const blog = createNuxtContent({
  name: 'blog',
  source: forge({ provider, repo: 'acme/blog', ref: lastCommit('main'), path: 'blog', prefix: '/blog' }),
  cache,
})

export const content = createNuxtContentHub([docs, blog])
