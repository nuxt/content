import { existsSync, mkdtempSync, readFileSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, describe, it, expect } from 'vitest'
import { chromium } from 'playwright-core'
import { setup, useTestContext } from '@nuxt/test-utils/e2e'
import { serveStatic } from '../fixtures/static-server'
import { startVercelFunction } from '../fixtures/vercel-function'

// The fixture's cache driver throws at build, where a shared cache such as Vercel's Runtime Cache can't be reached.
describe('a source following a branch, with a shared cache driver', async () => {
  // Fails the build when the prerender uses the shared driver.
  await setup({
    rootDir: fileURLToPath(new URL('../fixtures/live', import.meta.url)),
    server: false,
  })
  const servers: Awaited<ReturnType<typeof startVercelFunction>>[] = []
  afterAll(() => servers.forEach(server => server.stop()))
  const start = async (LIVE_CACHE_DIR = mkdtempSync(join(tmpdir(), 'nuxt-content-live-'))) => {
    const server = await startVercelFunction(useTestContext().nuxt!.options.nitro.output!.dir!, { LIVE_CACHE_DIR })
    servers.push(server)
    return server
  }
  const push = (url: string, head: string) => fetch(`${url}/api/push`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ head }) }).then(response => response.json())

  it('moves to the pushed commit on `refresh()`, and reports what changed', { timeout: 20_000 }, async () => {
    const { url } = await start()
    expect(await fetch(`${url}/__nuxt_content/get/`).then(response => response.text())).toContain('Docs at d1')
    expect(await push(url, 'd3')).toEqual({
      from: 'd1',
      to: 'd3',
      changed: ['/', '/new'],
      removed: ['/old'],
      navigation: true,
      tags: ['content:path:/', 'content:path:/new', 'content:path:/old', 'content:query', 'content:search', 'content:list', 'content:navigation'],
      urls: {
        purge: ['manifest.json', 'manifest/default.json', 'snapshot/default.json', 'navigation', 'get/', 'get/new', 'get/old'].map(path => `/__nuxt_content/${path}`),
        warm: ['/__nuxt_content/at/d3/manifest/default.json', '/__nuxt_content/at/d3/snapshot/default.json'],
      },
    })
    expect(await fetch(`${url}/__nuxt_content/get/`).then(response => response.text())).toContain('Docs at d3')
  })

  it('stores the commit it serves in the shared driver on the servers', { timeout: 20_000 }, async () => {
    const dir = mkdtempSync(join(tmpdir(), 'nuxt-content-live-'))
    const { url } = await start(dir)
    expect(await fetch(`${url}/__nuxt_content/get/`).then(response => response.text())).toContain('Docs at d1')
    expect(readdirSync(dir).map(decodeURIComponent)).toContain('default:head-ref')
  })

  // The unversioned routes redirect to the live commit, which a file of the build would shadow on the CDN.
  it('publishes the build commit\'s manifest and snapshot under `at/<sha>/` only', () => {
    const dir = join(useTestContext().nuxt!.options.nitro.output!.dir!, 'static/__nuxt_content')
    const files = ['manifest.json', 'manifest/default.json', 'snapshot/default.json', 'at/d1/manifest.json', 'at/d1/manifest/default.json', 'at/d1/snapshot/default.json']
    expect(files.filter(file => existsSync(join(dir, file)))).toEqual(['at/d1/manifest.json', 'at/d1/manifest/default.json', 'at/d1/snapshot/default.json'])
  })

  it('stores the build commit\'s manifest and snapshot in the server assets, for cold starts', () => {
    const dir = join(useTestContext().nuxt!.options.buildDir, 'content/prerender')
    const read = (file: string) => JSON.parse(readFileSync(join(dir, file), 'utf8'))
    expect([read('manifest.json').ref, read('default/manifest.json').ref, read('default/snapshot.json').ref]).toEqual(['d1', 'd1', 'd1'])
  })

  it('reads the pushed commit in the browser after `refresh()`, from the worker and `app/content.ts`', { timeout: 60_000 }, async () => {
    const fn = await start()
    const cdn = serveStatic(join(useTestContext().nuxt!.options.nitro.output!.dir!, 'static'), fn.url)
    await new Promise<void>(resolve => cdn.listen(0, '127.0.0.1', resolve))
    const browser = await chromium.launch()
    afterAll(async () => {
      await browser.close()
      cdn.close()
    })
    const origin = `http://127.0.0.1:${(cdn.address() as { port: number }).port}`
    const read = async () => {
      const page = await browser.newPage()
      await page.goto(`${origin}/`)
      const titles = JSON.parse(await page.locator('#titles').textContent() ?? '')
      const worker = await page.workers()[0]!.evaluate(() => performance.getEntriesByType('resource').map(entry => new URL(entry.name).pathname).filter(path => path.endsWith('.json')))
      // Answered by the handler, not a file of the build.
      const redirect = await fetch(`${origin}/__nuxt_content/snapshot/default.json`, { redirect: 'manual' }).then(response => [response.status, response.headers.get('location')])
      await page.close()
      return { titles, worker, redirect }
    }

    expect(await read()).toEqual({ titles: ['Docs at d1', 'Docs at d1'], worker: ['/__nuxt_content/snapshot/default.json'], redirect: [302, '../at/d1/snapshot/default.json'] })
    await push(fn.url, 'd3')
    expect(await read()).toEqual({ titles: ['Docs at d3', 'Docs at d3'], worker: ['/__nuxt_content/snapshot/default.json'], redirect: [302, '../at/d3/snapshot/default.json'] })
  })

  // A manifest loaded before a push and bodies after it would list one commit and read another.
  it('keeps `app/content.ts` on one commit when a push lands between its first list and its first read', { timeout: 60_000 }, async () => {
    const fn = await start()
    const cdn = serveStatic(join(useTestContext().nuxt!.options.nitro.output!.dir!, 'static'), fn.url)
    await new Promise<void>(resolve => cdn.listen(0, '127.0.0.1', resolve))
    const browser = await chromium.launch()
    afterAll(async () => {
      await browser.close()
      cdn.close()
    })
    const page = await browser.newPage()
    await page.goto(`http://127.0.0.1:${(cdn.address() as { port: number }).port}/?idle`)
    await page.locator('#titles').waitFor()
    type Content = { list: () => Promise<{ path: string }[]>, get: (path: string) => Promise<{ meta: { title: string } } | null> }
    expect(await page.evaluate(async () => (await (window as unknown as { __content: Content }).__content.list()).map(doc => doc.path))).toEqual(['/', '/old'])
    await push(fn.url, 'd3')
    expect(await page.evaluate(async () => (await (window as unknown as { __content: Content }).__content.get('/'))?.meta.title)).toBe('Docs at d1')
  })
})
