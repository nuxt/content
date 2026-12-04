import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, it, expect } from 'vitest'
import { setup, $fetch, createPage, useTestContext } from '@nuxt/test-utils/e2e'

const rootDir = fileURLToPath(new URL('../fixtures/v4-server', import.meta.url))
/** The server's own files that match `pattern`, without the dependencies Nitro copies next to them. */
function serverFilesMatching(pattern: RegExp) {
  const dir = join(useTestContext().nuxt!.options.nitro.output!.dir!, 'server')
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter(file => file.isFile() && file.name.endsWith('.mjs') && !join(file.parentPath, file.name).includes('/node_modules/'))
    .filter(file => pattern.test(readFileSync(join(file.parentPath, file.name), 'utf8')))
    .map(file => file.name)
}

const extension = async () => (await $fetch<{ meta: { extension: string } }>('/__nuxt_content/get/guide')).meta.extension

describe('`compatibilityVersion: 4` on the server, built', async () => {
  await setup({ rootDir, browser: true })

  it('keeps Comark\'s file meta', async () => {
    expect(await extension()).toBe('.md')
  })

  it('installs no v3 query API', async () => {
    expect(await $fetch('/api/plugins')).toEqual({ query: false })
  })

  it('loads no sqlite', () => {
    expect(serverFilesMatching(/sqlite/)).toEqual([])
  })

  it('bundles no live mode without `live`', () => {
    expect(serverFilesMatching(/live-commits/)).toEqual([])
  })

  it('reads through the server in the browser', async () => {
    const page = await createPage('/')
    const requests: string[] = []
    page.on('request', request => requests.push(new URL(request.url()).pathname))
    await page.reload()
    await page.locator('#extension', { hasText: '.md' }).waitFor()
    expect(requests.filter(path => path.startsWith('/__nuxt_content/'))).toEqual(['/__nuxt_content/get/guide'])
    await page.close()
  })

  it('keeps the snapshots in the server assets, out of the public files', () => {
    const { nuxt } = useTestContext()
    expect(existsSync(join(nuxt!.options.buildDir, 'content/prerender/default/snapshot.json'))).toBe(true)
    expect(existsSync(join(nuxt!.options.nitro.output!.dir!, 'public/__nuxt_content'))).toBe(false)
  })

  it('publishes a prerendered route whose path only starts like the content API\'s', () => {
    expect(existsSync(join(useTestContext().nuxt!.options.nitro.output!.dir!, 'public/__nuxt_content-guide.txt'))).toBe(true)
  })

  it('types no v3 collections on `import.meta.content`', () => {
    expect(readFileSync(join(useTestContext().nuxt!.options.buildDir, 'content/import-meta.d.ts'), 'utf8')).not.toContain('collections')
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
