import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, it, expect } from 'vitest'
import { setup, $fetch, useTestContext } from '@nuxt/test-utils/e2e'

const rootDir = fileURLToPath(new URL('./fixtures/v4-server', import.meta.url))
const extension = async () => (await $fetch<{ meta: { extension: string } }>('/__nuxt_content/get/guide')).meta.extension

describe('`compatibilityVersion: 4` on the server, built', async () => {
  await setup({ rootDir })

  it('keeps Comark\'s file meta', async () => {
    expect(await extension()).toBe('.md')
  })

  it('installs no v3 query API', async () => {
    expect(await $fetch('/api/plugins')).toEqual({ query: false })
  })

  it('loads no sqlite', () => {
    const dir = join(useTestContext().nuxt!.options.nitro.output!.dir!, 'server')
    // The server's own code, without the dependencies Nitro copies next to it.
    const files = readdirSync(dir, { recursive: true, withFileTypes: true })
      .filter(file => file.isFile() && file.name.endsWith('.mjs') && !join(file.parentPath, file.name).includes('/node_modules/'))
    expect(files.filter(file => /sqlite/.test(readFileSync(join(file.parentPath, file.name), 'utf8'))).map(file => file.name)).toEqual([])
  })
})

describe('`compatibilityVersion: 4` on the server, in dev', async () => {
  await setup({ rootDir, dev: true })

  it('keeps Comark\'s file meta', async () => {
    expect(await extension()).toBe('.md')
  })

  it('installs no v3 query API', async () => {
    expect(await $fetch('/api/plugins')).toEqual({ query: false })
  })
})
