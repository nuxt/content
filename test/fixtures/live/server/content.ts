import { createNuxtContent } from '@nuxt/content/server'
import forge, { lastCommit } from 'comark-content/sources/forge'
import { sharedDriver } from './cache'
import { provider } from './forge'

export const content = createNuxtContent({
  source: forge({ provider, repo: 'acme/docs', ref: lastCommit('main'), path: 'docs' }),
  cache: { driver: sharedDriver() },
})
