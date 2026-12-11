import { existsSync } from 'node:fs'
import { execFile, spawn } from 'node:child_process'
import { promisify } from 'node:util'
import { fileURLToPath } from 'node:url'
import { describe, it, expect } from 'vitest'

// Each fixture is installed on its own with `pnpm install --dir test/fixtures/<fixture>`; CI always does.
describe.each(['nuxt5', 'nuxt4-nitro3'])('%s', (fixture) => {
  const rootDir = fileURLToPath(new URL(`../fixtures/${fixture}`, import.meta.url))
  const nuxtBin = `${rootDir}/node_modules/nuxt/bin/nuxt.mjs`

  // NUXT_B9001: the module sets a `nitro` option Nitro v3 ignores.
  // NUXT_B9002: the module registers a handler without the `route` Nitro v3 requires.
  // NUXT_B9003: the module's server code imports Nitro v2 (`nitropack`, `#imports`), so Nuxt runs it through its compatibility layer.
  it.skipIf(!existsSync(nuxtBin) && !process.env.CI).each(['prepare', 'build'])('%s runs without the Nitro v2 compatibility layer', async (command) => {
    const { stdout, stderr } = await promisify(execFile)(process.execPath, [nuxtBin, command], { cwd: rootDir })
    expect(stdout + stderr).not.toMatch(/NUXT_B900[123]/)
  }, 120_000)

  // Reuses `.output` from `build` above.
  it.skipIf(!existsSync(nuxtBin) && !process.env.CI)('tags a response with the content it read, in the `cacheTags.header` header', async () => {
    // Under `TEST` or `VITEST`, the server starts without printing its URL.
    const server = spawn(process.execPath, [`${rootDir}/.output/server/index.mjs`], { env: { ...process.env, PORT: '0', TEST: '', VITEST: '' } })
    try {
      const url = await new Promise<string>((resolve, reject) => {
        let output = ''
        server.stdout.on('data', (data) => {
          output += data
          // Matched with the space after it: a chunk may end inside the URL.
          const url = output.match(/(http:\/\/\S+)\s/)?.[1]
          if (url) resolve(url)
        })
        server.once('exit', code => reject(new Error(`The server exited with code ${code}`)))
      })
      const response = await fetch(url)
      expect(await response.text()).toContain('Hello')
      expect(response.headers.get('cache-tag')?.split(',').sort()).toEqual(['content', 'content:path:/', 'content:query', 'content:source:content'])
      // `server/routes/redirect.ts` returns `Response.redirect()`, whose headers are immutable.
      const redirect = await fetch(`${url}redirect`, { redirect: 'manual' })
      expect(redirect.status).toBe(302)
      expect(redirect.headers.get('cache-tag')).toContain('content:path:/')
    }
    finally {
      server.kill()
    }
  }, 30_000)
})
