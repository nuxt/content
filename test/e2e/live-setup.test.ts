import { fileURLToPath } from 'node:url'
import { describe, it, expect } from 'vitest'
import { loadNuxt } from '@nuxt/kit'

const rootDir = fileURLToPath(new URL('../fixtures/live', import.meta.url))

describe('setup with a source following a branch', () => {
  it('fails with `compatibilityVersion: 3`', async () => {
    await expect(loadNuxt({ cwd: rootDir, overrides: { content: { compatibilityVersion: 3 } } })).rejects.toThrow(/`default` follows a branch.*`content\.compatibilityVersion: 4`/)
  })

  it('fails with `app/content.ts`', async () => {
    const layer = fileURLToPath(new URL('../fixtures/app-content/base-layer', import.meta.url))
    await expect(loadNuxt({ cwd: rootDir, overrides: { extends: [layer] } })).rejects.toThrow(/`default` follows a branch.*`app\/content\.ts`/)
  })
})
