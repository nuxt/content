import { mkdtempSync, readdirSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, describe, it, expect } from 'vitest'
import { setup, useTestContext } from '@nuxt/test-utils/e2e'
import { readArtifact } from 'comark-content'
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

  it('prerenders the commit the build read, despite a push during the build', async () => {
    const artifact = JSON.parse(readFileSync(join(useTestContext().nuxt!.options.buildDir, 'content/prerender/default/snapshot.json'), 'utf8'))
    expect(await readArtifact(artifact)).toMatchObject({ ref: 'd1' })
  })

  it('prerenders from the module\'s read, without listing the repository again', () => {
    expect((globalThis as { __livePrerender?: { listings: number } }).__livePrerender).toMatchObject({ listings: 0 })
  })

  it('moves to the pushed commit on `refresh()`, and reports what changed', { timeout: 20_000 }, async () => {
    const { url } = await start()
    expect(await fetch(`${url}/__nuxt_content/get/`).then(response => response.text())).toContain('Docs at d1')
    expect(await push(url, 'd3')).toEqual({ from: 'd1', to: 'd3', changed: ['/', '/new'], removed: ['/old'], navigation: true })
    expect(await fetch(`${url}/__nuxt_content/get/`).then(response => response.text())).toContain('Docs at d3')
  })

  it('stores the commit it serves in the shared driver on the servers', { timeout: 20_000 }, async () => {
    const dir = mkdtempSync(join(tmpdir(), 'nuxt-content-live-'))
    const { url } = await start(dir)
    expect(await fetch(`${url}/__nuxt_content/get/`).then(response => response.text())).toContain('Docs at d1')
    expect(readdirSync(dir).map(decodeURIComponent)).toContain('default:head-ref')
  })
})
