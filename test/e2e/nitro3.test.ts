import { existsSync } from 'node:fs'
import { execFile, spawn } from 'node:child_process'
import { promisify } from 'node:util'
import { fileURLToPath } from 'node:url'
import { describe, it, expect } from 'vitest'
import { startVercelFunction } from '../fixtures/vercel-function'

// Each fixture is installed on its own with `pnpm install --dir test/fixtures/<fixture>`; CI always does.
describe.each(['nuxt5', 'nuxt4-nitro3'])('%s', (fixture) => {
  const rootDir = fileURLToPath(new URL(`../fixtures/${fixture}`, import.meta.url))
  const nuxtBin = `${rootDir}/node_modules/nuxt/bin/nuxt.mjs`

  // NUXT_B9001: the module sets a `nitro` option Nitro v3 ignores.
  // NUXT_B9002: the module registers a handler without the `route` Nitro v3 requires.
  // NUXT_B9003: the module's server code imports Nitro v2 (`nitropack`, `#imports`), so Nuxt runs it through its compatibility layer.
  const run = (command: string) => promisify(execFile)(process.execPath, [nuxtBin, command], { cwd: rootDir }).then(({ stdout, stderr }) => stdout + stderr)
  // Shared, so a test selected alone still builds before it starts the server.
  let build: Promise<string> | undefined
  it.skipIf(!existsSync(nuxtBin) && !process.env.CI).each(['prepare', 'build'])('%s runs without the Nitro v2 compatibility layer', async (command) => {
    const output = command === 'build' ? build ??= run('build') : run(command)
    expect(await output).not.toMatch(/NUXT_B900[123]/)
  }, 120_000)

  it.skipIf(!existsSync(nuxtBin) && !process.env.CI)('serves the page and the content API in dev', async () => {
    const port = fixture === 'nuxt5' ? 3105 : 3106
    const dev = spawn(process.execPath, [nuxtBin, 'dev', '--port', String(port)], { cwd: rootDir })
    let output = ''
    dev.stdout.on('data', data => output += data)
    dev.stderr.on('data', data => output += data)
    try {
      // The CLI answers 503 with a loading page until the app is ready.
      await expect.poll(() => fetch(`http://localhost:${port}/`).then(r => r.status !== 503, () => false), { timeout: 60_000, interval: 500 }).toBe(true)
      // A deadline per request, so a stalled one still reaches `finally` and stops the server.
      expect(await (await fetch(`http://localhost:${port}/`, { signal: AbortSignal.timeout(30_000) })).text()).toContain('Hello')
      // Nuxt 4 proxies the API to the module's own instance under its dev base path.
      const manifest = await fetch(`http://localhost:${port}/__nuxt_content/manifest.json`, { signal: AbortSignal.timeout(30_000) })
      expect(manifest.status).toBe(200)
      expect(manifest.headers.get('content-type')).toContain('application/json')
      expect(await manifest.json()).toMatchObject({ name: 'manifest' })
      // NUXT_B9011: server code calls the global `$fetch`, which Nitro v3 doesn't provide.
      expect(output).not.toMatch(/NUXT_B90(0[123]|11)/)
    }
    finally {
      dev.kill()
    }
  }, 120_000)

  it.skipIf(!existsSync(nuxtBin) && !process.env.CI)('tags a response with the content it read', async () => {
    await (build ??= run('build'))
    const preload = fileURLToPath(new URL('../fixtures/cache-tags/vercel-request-context.mjs', import.meta.url))
    const server = await startVercelFunction(`${rootDir}/.vercel/output`, { NODE_OPTIONS: `--import ${preload}` })
    try {
      const response = await fetch(server.url)
      expect(await response.text()).toContain('Hello')
      expect(response.headers.get('x-cache-tags')?.split(',').sort()).toEqual(['content', 'content:path:/', 'content:query:content', 'content:source:content'])
    }
    finally {
      server.stop()
    }
  }, 150_000)
})
