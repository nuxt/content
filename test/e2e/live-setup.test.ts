import { fileURLToPath } from 'node:url'
import { describe, it, expect } from 'vitest'
import { loadNuxt } from '@nuxt/kit'
import { liveFixtureDir } from '../fixtures/live-fixture'

describe('setup with a source following a branch', () => {
  it('fails with `compatibilityVersion: 3`: the browser would read the snapshot written at build', async () => {
    await expect(loadNuxt({ cwd: liveFixtureDir, overrides: { content: { compatibilityVersion: 3 } } })).rejects.toThrow(/`site` follows a branch.*`content\.compatibilityVersion: 4`/)
  })

  it('fails with `app/content.ts`: its browser instance would read the snapshot written at build', async () => {
    const layer = fileURLToPath(new URL('../fixtures/app-content/base-layer', import.meta.url))
    await expect(loadNuxt({ cwd: liveFixtureDir, overrides: { extends: [layer] } })).rejects.toThrow(/`site` follows a branch.*`app\/content\.ts`/)
  })
})
