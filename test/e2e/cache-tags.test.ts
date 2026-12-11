import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, describe, it, expect } from 'vitest'
import { setup, useTestContext } from '@nuxt/test-utils/e2e'
import { startVercelFunction } from '../fixtures/vercel-function'

// The fixture's source follows `main`, and `/api/push` moves it to another commit and returns the `tags` of its `refresh()`.
// `vercel-request-context.mjs` echoes each response's `addCacheTag()` tags in `x-cache-tags`.
describe('cache tags', async () => {
  await setup({
    rootDir: fileURLToPath(new URL('../fixtures/cache-tags', import.meta.url)),
    server: false,
  })

  let server: Awaited<ReturnType<typeof startVercelFunction>>
  beforeAll(async () => {
    const preload = fileURLToPath(new URL('../fixtures/cache-tags/vercel-request-context.mjs', import.meta.url))
    server = await startVercelFunction(useTestContext().nuxt!.options.nitro.output!.dir!, { NODE_OPTIONS: `--import ${preload}` })
  })
  afterAll(() => server?.stop())

  const URLS = ['/', '/guide', '/guide/_payload.json', '/other', '/missing', '/raw/guide', '/md/guide', '/__nuxt_content/get/guide', '/preview/guide', '/all']

  /** Each URL's status and cache tags, as Vercel would cache them. */
  const responses = async () => Object.fromEntries(await Promise.all(URLS.map(async (url) => {
    const response = await fetch(`${server.url}${url}`, { headers: { accept: 'text/html' } })
    await response.arrayBuffer()
    return [url, { status: response.status, tags: response.headers.get('x-cache-tags')?.split(',').sort() ?? [] }] as const
  })))
  const push = (head: string) => fetch(`${server.url}/api/push`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ head }) }).then(response => response.json() as Promise<string[]>)
  /** The URLs whose cached response a purge of `purged` reaches. */
  const stale = (before: Awaited<ReturnType<typeof responses>>, purged: string[]) => URLS.filter(url => before[url]!.tags.some(tag => purged.includes(tag)))

  it('tags each response with what it read, through sub-requests, local fetches, and error pages', { timeout: 30_000 }, async () => {
    const read = (path: string) => ['content', `content:path:${path}`, 'content:source:default']
    const page = (path: string) => ['content', 'content:navigation', `content:path:${path}`, 'content:source:default']
    expect(await responses()).toEqual({
      // Read during SSR through `/__nuxt_content`, the navigation in `app.vue` and the page in `[...slug].vue`.
      '/': { status: 200, tags: page('/') },
      '/guide': { status: 200, tags: page('/guide') },
      '/guide/_payload.json': { status: 200, tags: page('/guide') },
      '/other': { status: 200, tags: page('/other') },
      // The missed path, so a push that adds the page reaches the cached 404.
      '/missing': { status: 404, tags: ['content', 'content:navigation', 'content:path:/missing'] },
      '/raw/guide': { status: 200, tags: read('/guide') },
      // Its reads happen in the `/raw/guide` it fetches.
      '/md/guide': { status: 200, tags: read('/guide') },
      '/__nuxt_content/get/guide': { status: 200, tags: read('/guide') },
      // `withRef()` reads don't tag.
      '/preview/guide': { status: 200, tags: [] },
      // 201 paths are past Vercel's 128 tags.
      '/all': { status: 200, tags: ['content', 'content:query'] },
    })
  })

  it('purges exactly the responses that read a document whose body changed', { timeout: 30_000 }, async () => {
    const before = await responses()
    const purged = await push('c2')
    expect(purged.sort()).toEqual(['content:path:/guide', 'content:query', 'content:search'])
    expect(stale(before, purged)).toEqual(['/guide', '/guide/_payload.json', '/raw/guide', '/md/guide', '/__nuxt_content/get/guide', '/all'])
  })

  it('purges every response that read the navigation, and the cached 404, when a page is added', { timeout: 30_000 }, async () => {
    const before = await responses()
    const purged = await push('c3')
    expect(purged).toContain('content:path:/missing')
    expect(purged).toContain('content:navigation')
    expect(stale(before, purged)).toEqual(['/', '/guide', '/guide/_payload.json', '/other', '/missing', '/all'])
    expect((await fetch(`${server.url}/missing`)).status).toBe(200)
  })
})
