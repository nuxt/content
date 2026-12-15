import { createNuxtContent } from '@nuxt/content/server'
import forge, { lastCommit } from 'comark-content/sources/forge'
import { sharedDriver } from '../../live/server/cache'
import { provider } from '../../live/server/forge'

export const content = createNuxtContent({
  sources: {
    docs: forge({ provider, repo: 'acme/docs', ref: lastCommit('main'), path: 'docs', prefix: '/docs' }),
    blog: forge({ provider, repo: 'acme/blog', ref: lastCommit('main'), path: 'blog', prefix: '/blog' }),
  },
  cache: { driver: sharedDriver() },
})
