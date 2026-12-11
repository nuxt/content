import { existsSync, mkdtempSync, readdirSync } from 'node:fs'
import type { Server } from 'node:http'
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
      // Under the module's base path, for a site to purge and warm its CDN.
      urls: {
        purge: ['head.json', 'head/default.json', 'manifest.json', 'manifest/default.json', 'snapshot/default.json', 'navigation', 'get/', 'get/new', 'get/old'].map(path => `/__nuxt_content/${path}`),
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

  it('publishes no manifest or snapshot from the build, which the CDN would serve in front of the live commit', () => {
    const dir = join(useTestContext().nuxt!.options.nitro.output!.dir!, 'static/__nuxt_content')
    expect(['manifest.json', 'manifest/default.json', 'snapshot/default.json', 'head.json', 'head/default.json', 'at'].filter(file => existsSync(join(dir, file)))).toEqual([])
  })

  it('reads the pushed commit in the browser after `refresh()`, from the worker and `app/content.ts`', { timeout: 60_000 }, async () => {
    const fn = await start()
    // The CDN: the build's static files, then the function.
    const cdn: Server = serveStatic(join(useTestContext().nuxt!.options.nitro.output!.dir!, 'static'), fn.url)
    await new Promise<void>(resolve => cdn.listen(0, '127.0.0.1', resolve))
    const browser = await chromium.launch()
    afterAll(async () => {
      await browser.close()
      cdn.close()
    })
    const read = async () => {
      const page = await browser.newPage()
      await page.goto(`http://127.0.0.1:${(cdn.address() as { port: number }).port}/`)
      await page.locator('#mounted').waitFor()
      type Reader = { get: (key: string) => Promise<{ meta: { title: string } } | null> }
      const titles = await page.evaluate(async () => {
        const { __worker, __content } = window as unknown as { __worker: Reader, __content: Reader }
        return [(await __worker.get('/'))?.meta.title, (await __content.get('/'))?.meta.title]
      })
      const worker = await page.workers()[0]!.evaluate(() => performance.getEntriesByType('resource').map(entry => new URL(entry.name).pathname).filter(path => path.endsWith('.json')))
      await page.close()
      return { titles, worker }
    }

    expect(await read()).toEqual({ titles: ['Docs at d1', 'Docs at d1'], worker: ['/__nuxt_content/head/default.json', '/__nuxt_content/at/d1/manifest/default.json', '/__nuxt_content/at/d1/snapshot/default.json'] })
    await push(fn.url, 'd3')
    expect(await read()).toEqual({ titles: ['Docs at d3', 'Docs at d3'], worker: ['/__nuxt_content/head/default.json', '/__nuxt_content/at/d3/manifest/default.json', '/__nuxt_content/at/d3/snapshot/default.json'] })
  })
})
