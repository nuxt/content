import { fileURLToPath } from 'node:url'
import { describe, it, expect } from 'vitest'
import { setup, $fetch } from '@nuxt/test-utils/e2e'

const rootDir = fileURLToPath(new URL('../fixtures/content-entry-alias', import.meta.url))
const title = async () => (await $fetch<{ meta: { title: string } }>('/__nuxt_content/get/')).meta.title

describe('a layer\'s `server/content.ts` importing an app alias, built', async () => {
  await setup({ rootDir })

  it('reads the source it picks outside dev', async () => {
    expect(await title()).toBe('Read in the build')
  })
})

describe('a layer\'s `server/content.ts` importing an app alias, in dev', async () => {
  await setup({ rootDir, dev: true })

  it('reads the source it picks in dev', async () => {
    expect(await title()).toBe('Read in dev')
  })
})
