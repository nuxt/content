import { existsSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, it, expect } from 'vitest'
import { buildNuxt, loadNuxt } from '@nuxt/kit'

const rootDir = fileURLToPath(new URL('../fixtures/live', import.meta.url))

describe('setup with a source following a branch', () => {
  it('fails with `compatibilityVersion: 3`', async () => {
    await expect(loadNuxt({ cwd: rootDir, overrides: { content: { compatibilityVersion: 3 } } })).rejects.toThrow(/`default` follows a branch.*`content\.compatibilityVersion: 4`/)
  })

  it('publishes the build\'s manifest and snapshot on a static host, and never the routes of the live commit', { timeout: 120_000 }, async () => {
    const dir = mkdtempSync(join(tmpdir(), 'nuxt-content-live-static-'))
    const nuxt = await loadNuxt({
      cwd: rootDir,
      overrides: {
        buildDir: join(dir, '.nuxt'),
        nitro: { preset: 'static', output: { dir: join(dir, '.output') }, prerender: { routes: ['/__nuxt_content/at/d1/snapshot/default.json'] } },
      },
    })
    await buildNuxt(nuxt)
    await nuxt.close()
    const published = join(dir, '.output/public/__nuxt_content')
    expect(['manifest.json', 'manifest/default.json', 'snapshot/default.json', 'at'].filter(file => existsSync(join(published, file)))).toEqual(['manifest.json', 'manifest/default.json', 'snapshot/default.json'])
  })
})
