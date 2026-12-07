import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, describe, it, expect } from 'vitest'
import { buildNuxt, loadNuxt } from '@nuxt/kit'
import { setup, useTestContext } from '@nuxt/test-utils/e2e'
import { forge, json, liveFixtureDir, push, title, tmpDir, useLiveServers } from '../fixtures/live-fixture'
import { startVercelFunction } from '../fixtures/vercel-function'

describe('sources following a branch, one per repository', async () => {
  // The build shares its cache driver with the servers, as on Vercel.
  const buildCacheDir = tmpDir()
  process.env.LIVE_CACHE_DIR = buildCacheDir
  afterAll(() => {
    delete process.env.LIVE_CACHE_DIR
  })
  await setup({
    rootDir: liveFixtureDir,
    server: false,
  })
  const start = useLiveServers()

  it('leaves the commit to serve to the servers: the build stores none in the shared cache driver', { timeout: 20_000 }, async () => {
    const server = await start({ LIVE_CACHE_DIR: buildCacheDir, LIVE_DOCS_HEAD: 'd3' })
    expect(await title(server, '/docs')).toBe('Docs at d3')
  })

  it('serves each source at the commit its `ref` function returns', { timeout: 20_000 }, async () => {
    const server = await start()
    expect(await title(server, '/')).toBe('Home at s1')
    expect(await title(server, '/docs')).toBe('Docs at d1')
  })

  it('moves a source to the pushed commit on `refresh()`, and reports what changed in it', { timeout: 20_000 }, async () => {
    const server = await start()
    expect(await title(server, '/docs')).toBe('Docs at d1')
    // `d3` changes the docs home, adds a page and deletes one.
    expect((await push<Record<string, unknown>>(server, 'acme/docs', 'd3')).docs).toEqual({ from: 'd1', to: 'd3', changed: ['/docs', '/docs/new'], removed: ['/docs/old'], navigation: true })
    expect(await title(server, '/docs')).toBe('Docs at d3')
    expect(await title(server, '/')).toBe('Home at s1')
  })

  it('serves on every server the commit one of them refreshed to, through the shared cache driver', { timeout: 20_000 }, async () => {
    const LIVE_CACHE_DIR = tmpDir()
    const first = await start({ LIVE_CACHE_DIR })
    const second = await start({ LIVE_CACHE_DIR })
    expect(await title(first, '/docs')).toBe('Docs at d1')
    expect(await title(second, '/docs')).toBe('Docs at d1')

    await push(first, 'acme/docs', 'd3')
    await forge(second, 'reset')
    expect(await title(second, '/docs')).toBe('Docs at d3')
    expect((await forge(second)).asked.filter(request => /^(?:head|commits) /.test(request))).toEqual([])
  })

  // Fails until comark-content keys the shared head by branch: it's stored as `head-ref` per instance name.
  it.fails('serves each build its own branch when two builds share one cache driver', { timeout: 180_000 }, async () => {
    const buildDir = tmpDir()
    const nuxt = await loadNuxt({ cwd: liveFixtureDir, overrides: { buildId: 'preview', buildDir, nitro: { output: { dir: join(buildDir, 'output') } } } })
    try {
      await buildNuxt(nuxt)
    }
    finally {
      await nuxt.close()
    }
    // Two deployments, such as previews of two branches, on one shared cache.
    const LIVE_CACHE_DIR = tmpDir()
    const main = await start({ LIVE_CACHE_DIR })
    expect(await title(main, '/docs')).toBe('Docs at d1')
    const preview = await startVercelFunction(join(buildDir, 'output'), { LIVE_CACHE_DIR, LIVE_FORGE: 'online', LIVE_DOCS_HEAD: 'd3' })
    try {
      expect(await title(preview, '/docs')).toBe('Docs at d3')
      expect(await title(main, '/docs')).toBe('Docs at d1')
    }
    finally {
      preview.stop()
    }
  })

  it('serves a cold start from the build snapshot, at its commit, when the forge is down', { timeout: 20_000 }, async () => {
    const server = await start({ LIVE_FORGE: 'offline' })
    expect(await title(server, '/')).toBe('Home at s1')
    expect(await title(server, '/docs')).toBe('Docs at d1')
    expect(JSON.stringify(await json(server, '/__nuxt_content/get/docs/guide'))).toContain('Read it first.')
    expect((await forge(server)).asked.filter(request => /^(?:tree|file) /.test(request))).toEqual([])
  })

  it('reads only the files that changed since the build on a cold start at a newer commit', { timeout: 20_000 }, async () => {
    const server = await start()
    await push(server, 'acme/docs', 'd3', false)
    expect(await title(server, '/docs')).toBe('Docs at d3')
    expect(JSON.stringify(await json(server, '/__nuxt_content/get/docs/guide'))).toContain('Read it first.')
    expect((await forge(server)).asked.filter(request => request.startsWith('file acme/docs')).sort()).toEqual([
      'file acme/docs@d3:docs/index.md',
      'file acme/docs@d3:docs/new.md',
    ])
  })

  it('renders a page pushed after the build with a component no document used at build', { timeout: 20_000 }, async () => {
    const server = await start()
    await push(server, 'acme/docs', 'd3')
    const html = await fetch(`${server.url}/docs/new`).then(response => response.text())
    expect(html).toMatch(/<div class="live-alert"[^>]*>.*Only since d3\./s)
  })

  it('generates the types from the declared schemas, without asking the forge', () => {
    const types = readFileSync(join(useTestContext().nuxt!.options.buildDir, 'content/types.d.ts'), 'utf8')
    expect(types).toMatch(/interface DocsData \{[^}]*badge\?: string/)
    // The copies of the fixture's forge the module process imported.
    const copies = (globalThis as { __liveModuleForge?: { asked: string[] }[] }).__liveModuleForge!
    expect(copies.length).toBeGreaterThan(0)
    expect(copies.flatMap(copy => copy.asked)).toEqual([])
  })

  it('publishes no static snapshot, even with `app/content.worker.ts`', () => {
    const outputDir = useTestContext().nuxt!.options.nitro.output!.dir!
    expect(existsSync(join(outputDir, 'static'))).toBe(true)
    expect(existsSync(join(outputDir, 'static/__nuxt_content'))).toBe(false)
  })
})

describe('a build while a `ref` function fails', () => {
  it('fails, so no deployment ships without its snapshot', { timeout: 120_000 }, async () => {
    process.env.LIVE_DOWN = 'acme/site'
    const buildDir = tmpDir()
    const nuxt = await loadNuxt({ cwd: liveFixtureDir, overrides: { buildDir, nitro: { output: { dir: join(buildDir, 'output') } } } })
    try {
      await expect(buildNuxt(nuxt)).rejects.toThrow(/failed to prerender: `\/__nuxt_content\/manifest\.json`/)
    }
    finally {
      delete process.env.LIVE_DOWN
      await nuxt.close()
    }
  })
})
