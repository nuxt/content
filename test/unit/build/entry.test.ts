import { join } from 'node:path'
import { describe, it, expect } from 'vitest'
import { resolveAppContentEntry, resolveServerContentEntry } from '../../../src/build/entry'
import { createProject } from './project'

describe('resolveServerContentEntry', () => {
  it('uses the `server/content.ts` of a layer', async () => {
    const { nuxt, rootDir } = await createProject(['layer/server/content.ts'])
    expect(resolveServerContentEntry(nuxt)).toBe(join(rootDir, 'layer/server/content'))
  })

  it('prefers the project\'s `server/content.ts`', async () => {
    const { nuxt, rootDir } = await createProject(['server/content.ts', 'layer/server/content.ts'])
    expect(resolveServerContentEntry(nuxt)).toBe(join(rootDir, 'server/content'))
  })

  it('finds none without a `server/content.ts`', async () => {
    const { nuxt } = await createProject(['content.config.ts'])
    expect(resolveServerContentEntry(nuxt)).toBeUndefined()
  })
})

describe('resolveAppContentEntry', () => {
  it('uses the project\'s `app/content.ts`', async () => {
    const { nuxt, rootDir } = await createProject(['app/content.ts'])
    expect(resolveAppContentEntry(nuxt)).toBe(join(rootDir, 'app/content'))
  })
})
