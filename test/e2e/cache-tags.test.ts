import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, describe, it, expect } from 'vitest'
import { setup, useTestContext } from '@nuxt/test-utils/e2e'
import type { ContentRefresh } from 'comark-content'
import { startVercelFunction } from '../fixtures/vercel-function'

const artefacts = (commit: string) => ['manifest', 'snapshot'].map(kind => `/__nuxt_content/at/${commit}/${kind}/default.json`)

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

  const URLS = ['/', '/guide', '/guide/_payload.json', '/other', '/missing', '/raw/guide', '/raw/other', '/raw/a,b', '/raw/unicode', '/md/guide', '/__nuxt_content/get/guide', '/preview/guide', '/all']

  const responses = async () => Object.fromEntries(await Promise.all(URLS.map(async (url) => {
    const response = await fetch(`${server.url}${url}`, { headers: { accept: 'text/html' } })
    await response.arrayBuffer()
    return [url, { status: response.status, tags: response.headers.get('x-cache-tags')?.split(',').sort() ?? [] }] as const
  })))
  const push = (head: string) => fetch(`${server.url}/api/push`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ head }) }).then(response => response.json() as Promise<ContentRefresh>)
  const stale = (before: Awaited<ReturnType<typeof responses>>, purged: string[]) => URLS.filter(url => before[url]!.tags.some(tag => purged.includes(tag)))

  it('tags each response with what it read, through sub-requests, local fetches, and error pages', { timeout: 30_000 }, async () => {
    const read = (path: string) => ['content', `content:path:${path}`, 'content:source:default']
    const page = (path: string) => ['content', 'content:navigation', `content:path:${path}`, 'content:source:default']
    expect(await responses()).toEqual({
      '/': { status: 200, tags: page('/') },
      '/guide': { status: 200, tags: page('/guide') },
      '/guide/_payload.json': { status: 200, tags: page('/guide') },
      '/other': { status: 200, tags: page('/other') },
      '/missing': { status: 404, tags: ['content', 'content:navigation', 'content:path:/missing'] },
      '/raw/guide': { status: 200, tags: ['content', 'content:path:/guide', 'content:query', 'content:source:default'] },
      '/raw/other': { status: 200, tags: ['content', 'content:query'] },
      '/raw/a,b': { status: 404, tags: ['content', 'content:query'] },
      '/raw/unicode': { status: 404, tags: ['content', 'content:query'] },
      '/md/guide': { status: 200, tags: read('/guide') },
      '/__nuxt_content/get/guide': { status: 200, tags: read('/guide') },
      '/preview/guide': { status: 200, tags: [] },
      '/all': { status: 200, tags: ['content', 'content:query'] },
    })
  })

  it('purges exactly the responses that read a document whose body changed', { timeout: 30_000 }, async () => {
    const before = await responses()
    const { tags: purged } = await push('c2')
    expect(purged.sort()).toEqual(['content:path:/_partial', 'content:path:/guide', 'content:query', 'content:search'])
    expect(stale(before, purged)).toEqual(['/guide', '/guide/_payload.json', '/raw/guide', '/raw/other', '/raw/a,b', '/raw/unicode', '/md/guide', '/__nuxt_content/get/guide', '/all'])
  })

  it('purges every response that read the navigation, and the cached 404, when a page is added', { timeout: 30_000 }, async () => {
    // From `c2`, also when this test runs alone.
    await push('c2')
    const before = await responses()
    const { tags: purged } = await push('c3')
    expect(purged).toContain('content:path:/missing')
    expect(purged).toContain('content:navigation')
    expect(stale(before, purged)).toEqual(['/', '/guide', '/guide/_payload.json', '/other', '/missing', '/raw/guide', '/raw/other', '/raw/a,b', '/raw/unicode', '/all'])
    expect((await fetch(`${server.url}/missing`)).status).toBe(200)
  })

  it('warms the pages and payloads a body edit changed, without partials', { timeout: 30_000 }, async () => {
    await push('c1')
    const { urls } = await push('c2')
    expect(urls).toEqual({
      purge: ['manifest.json', 'manifest/default.json', 'snapshot/default.json', 'get/_partial', 'get/guide'].map(path => `/__nuxt_content/${path}`),
      warm: [...artefacts('c2'), '/guide', '/guide/_payload.json'],
    })
  })

  it('warms every page and payload, through `content:warm-routes`, when the navigation changes', { timeout: 30_000 }, async () => {
    await push('c2')
    const pages = ['/', '/guide', '/missing', '/renamed/other']
    expect((await push('c3')).urls.warm).toEqual([...artefacts('c3'), ...pages, ...pages.map(page => `${page === '/' ? '' : page}/_payload.json`)])
  })

  it('warms pages and payloads under the base URL', { timeout: 30_000 }, async () => {
    const based = await startVercelFunction(useTestContext().nuxt!.options.nitro.output!.dir!, { NUXT_APP_BASE_URL: '/docs/' })
    try {
      const push = (head: string) => fetch(`${based.url}/docs/api/push`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ head }) }).then(response => response.json() as Promise<ContentRefresh>)
      await push('c1')
      expect((await push('c2')).urls.warm).toEqual([...artefacts('c2'), '/docs/guide', '/docs/guide/_payload.json'])
    }
    finally {
      based.stop()
    }
  })

  it('warms no page when nothing changed', { timeout: 30_000 }, async () => {
    await push('c3')
    const { changed, navigation, urls } = await push('c3')
    expect({ changed, navigation, warm: urls.warm }).toEqual({ changed: [], navigation: false, warm: artefacts('c3') })
  })
})
