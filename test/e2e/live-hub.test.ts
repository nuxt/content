import { existsSync, mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, describe, it, expect } from 'vitest'
import { chromium } from 'playwright-core'
import { setup, useTestContext } from '@nuxt/test-utils/e2e'
import { readArtifact, type CacheArtifact, type Manifest } from 'comark-content'
import type { NuxtContentWorker } from '../../src/runtime/app/worker/client'
import { serveStatic } from '../fixtures/static-server'
import { startVercelFunction } from '../fixtures/vercel-function'

describe('a hub of sources that each follow a branch', async () => {
  await setup({
    rootDir: fileURLToPath(new URL('../fixtures/live-hub', import.meta.url)),
    server: false,
  })
  const output = () => useTestContext().nuxt!.options.nitro.output!.dir!
  const servers: Awaited<ReturnType<typeof startVercelFunction>>[] = []
  afterAll(() => servers.forEach(server => server.stop()))
  const start = async () => {
    const server = await startVercelFunction(output(), { LIVE_CACHE_DIR: mkdtempSync(join(tmpdir(), 'nuxt-content-live-hub-')) })
    servers.push(server)
    return server
  }
  const push = (url: string, repo: string, head: string) => fetch(`${url}/api/push`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ repo, head }) })
  const paths = async (artifact: CacheArtifact) => Object.keys((await readArtifact<Manifest>(artifact)).items).sort()

  it('publishes each instance under `at/<sha>/` of its own build commit, and no merged manifest', () => {
    const dir = join(output(), 'static/__nuxt_content')
    const files = ['manifest.json', 'manifest/docs.json', 'snapshot/docs.json', 'at/d1/manifest/docs.json', 'at/d1/snapshot/docs.json', 'at/b1/manifest/blog.json', 'at/b1/snapshot/blog.json']
    expect(files.filter(file => existsSync(join(dir, file)))).toEqual(['at/d1/manifest/docs.json', 'at/d1/snapshot/docs.json', 'at/b1/manifest/blog.json', 'at/b1/snapshot/blog.json'])
  })

  it('routes the head and redirects to the function, `at/<sha>/…` to an ISR function, and leaves the other routes to the site\'s catch-all ISR', () => {
    const { routes } = JSON.parse(readFileSync(join(output(), 'config.json'), 'utf8')) as { routes: { src?: string, dest?: string, handle?: string }[] }
    // The first route after the static files that matches, as Vercel resolves it.
    const destination = (path: string) => routes.slice(routes.findIndex(route => route.handle === 'filesystem')).find(route => route.dest && new RegExp(route.src!).test(path))!.dest!.split('?')[0]
    const paths = ['head/docs.json', 'manifest.json', 'manifest/docs.json', 'snapshot/docs.json', 'at/d1/snapshot/docs.json', 'get/docs', 'navigation']
    expect(Object.fromEntries(paths.map(path => [path, destination(`/__nuxt_content/${path}`)]))).toEqual({
      'head/docs.json': '/__fallback',
      'manifest.json': '/__fallback',
      'manifest/docs.json': '/__fallback',
      'snapshot/docs.json': '/__fallback',
      'at/d1/snapshot/docs.json': '/__nuxt_content/at/[...]-isr',
      'get/docs': '/[...]-isr',
      'navigation': '/[...]-isr',
    })
    expect(JSON.parse(readFileSync(join(output(), 'functions/__nuxt_content/at/[...]-isr.prerender-config.json'), 'utf8'))).toEqual({ expiration: false })
  })

  it('keeps the merged manifest in the server assets only, as a push makes it stale', { timeout: 20_000 }, async () => {
    const fn = await start()
    const build = await paths(JSON.parse(readFileSync(join(useTestContext().nuxt!.options.buildDir, 'content/prerender/manifest.json'), 'utf8')))
    await push(fn.url, 'acme/docs', 'd3')
    const live = await paths(await fetch(`${fn.url}/__nuxt_content/manifest.json`).then(response => response.json()))
    expect({ build, live }).toEqual({ build: ['/blog', '/docs', '/docs/old'], live: ['/blog', '/docs', '/docs/new'] })
  })

  it('reads each instance at its live commit in the worker, after a push to one repository', { timeout: 60_000 }, async () => {
    const fn = await start()
    const cdn = serveStatic(join(output(), 'static'), fn.url)
    await new Promise<void>(resolve => cdn.listen(0, '127.0.0.1', resolve))
    const browser = await chromium.launch()
    afterAll(async () => {
      await browser.close()
      cdn.close()
    })
    const origin = `http://127.0.0.1:${(cdn.address() as { port: number }).port}`
    const read = async () => {
      const page = await browser.newPage()
      await page.goto(`${origin}/?idle`)
      await page.locator('#titles').waitFor()
      const titles = await page.evaluate(async () => {
        const worker = (window as unknown as { __worker: NuxtContentWorker }).__worker
        return [(await worker.get('/docs'))?.meta.title, (await worker.get('/blog'))?.meta.title]
      })
      await page.close()
      const redirects = await Promise.all(['docs', 'blog'].map(name => fetch(`${origin}/__nuxt_content/snapshot/${name}.json`, { redirect: 'manual' }).then(response => response.headers.get('location'))))
      return { titles, redirects }
    }

    expect(await read()).toEqual({ titles: ['Docs at d1', 'Blog at b1'], redirects: ['../at/d1/snapshot/docs.json', '../at/b1/snapshot/blog.json'] })
    await push(fn.url, 'acme/docs', 'd3')
    expect(await read()).toEqual({ titles: ['Docs at d3', 'Blog at b1'], redirects: ['../at/d3/snapshot/docs.json', '../at/b1/snapshot/blog.json'] })
  })
})
