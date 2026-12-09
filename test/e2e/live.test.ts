import { fileURLToPath } from 'node:url'
import { afterAll, describe, it, expect } from 'vitest'
import { setup, useTestContext } from '@nuxt/test-utils/e2e'
import { startVercelFunction } from '../fixtures/vercel-function'

describe('a source following a branch', async () => {
  await setup({
    rootDir: fileURLToPath(new URL('../fixtures/live', import.meta.url)),
    server: false,
  })
  const servers: Awaited<ReturnType<typeof startVercelFunction>>[] = []
  afterAll(() => servers.forEach(server => server.stop()))
  const start = async () => {
    const server = await startVercelFunction(useTestContext().nuxt!.options.nitro.output!.dir!)
    servers.push(server)
    return server
  }
  const push = (url: string, head: string) => fetch(`${url}/api/push`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ head }) }).then(response => response.json())

  it('moves to the pushed commit on `refresh()`, and reports what changed', { timeout: 20_000 }, async () => {
    const { url } = await start()
    expect(await fetch(`${url}/__nuxt_content/get/`).then(response => response.text())).toContain('Docs at d1')
    expect(await push(url, 'd3')).toEqual({ from: 'd1', to: 'd3', changed: ['/', '/new'], removed: ['/old'], navigation: true })
    expect(await fetch(`${url}/__nuxt_content/get/`).then(response => response.text())).toContain('Docs at d3')
  })

  it('renders a page pushed after the build with a component no document used at build', { timeout: 20_000 }, async () => {
    const { url } = await start()
    await push(url, 'd3')
    expect(await fetch(`${url}/new`).then(response => response.text())).toMatch(/<div class="live-alert"[^>]*>.*Only since d3\./s)
  })
})
