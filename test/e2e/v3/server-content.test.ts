import { fileURLToPath } from 'node:url'
import { describe, it, expect } from 'vitest'
import { setup, $fetch } from '@nuxt/test-utils/e2e'

describe('a `server/content.ts` with `compatibilityVersion: 3`', async () => {
  await setup({
    rootDir: fileURLToPath(new URL('../../fixtures/v4-server', import.meta.url)),
    nuxtConfig: { content: { compatibilityVersion: 3 } },
  })

  it('gets the v3 query API from `createNuxtContent()`', async () => {
    expect(await $fetch('/api/plugins')).toEqual({ query: true })
  })

  it('returns v3\'s file meta', async () => {
    expect((await $fetch<{ meta: { extension: string } }>('/__nuxt_content/get/guide')).meta.extension).toBe('md')
  })
})
