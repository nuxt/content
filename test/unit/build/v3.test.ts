import { join } from 'node:path'
import { describe, it, expect, vi } from 'vitest'
import { resolveContentConfigs, setupV3 } from '../../../src/build/v3'
import { createProject } from './project'

// `setupV3()` registers components and imports, which need a running Nuxt.
vi.mock('@nuxt/kit', async importOriginal => ({
  ...await importOriginal<typeof import('@nuxt/kit')>(),
  addComponent: vi.fn(),
  addImports: vi.fn(),
  addServerImports: vi.fn(),
}))

const resolve = (...paths: string[]) => join('/module', ...paths)

describe('resolveContentConfigs', () => {
  it('lists the `content.config.ts` of every layer, lowest priority first', async () => {
    const { nuxt, rootDir } = await createProject(['content.config.ts', 'layer/content.config.ts'])
    expect(resolveContentConfigs(nuxt)).toEqual([join(rootDir, 'layer/content.config.ts'), join(rootDir, 'content.config.ts')])
  })
})

describe('setupV3', () => {
  it('builds the server entry from the `content.config.ts` files', async () => {
    const { nuxt } = await createProject(['content.config.ts'])
    expect(setupV3(nuxt, resolve, {}).serverEntry).toBe('/module/runtime/v3/server/entries/config')
  })

  it('leaves the server entry to a layer\'s `server/content.ts` over the project\'s `content.config.ts`', async () => {
    const { nuxt, rootDir } = await createProject(['content.config.ts', 'layer/server/content.ts'])
    expect(setupV3(nuxt, resolve, { serverEntry: join(rootDir, 'layer/server/content') }).serverEntry).toBeUndefined()
  })

  it('reads the `content/` directory without a `content.config.ts`', async () => {
    const { nuxt } = await createProject([])
    expect(setupV3(nuxt, resolve, {}).serverEntry).toBe('/module/runtime/v3/server/entries/default')
  })

  it('points `@nuxt/content/server` at the `createNuxtContent()` that adds the v3 plugins', async () => {
    const { nuxt } = await createProject([])
    expect(setupV3(nuxt, resolve, {}).alias).toEqual({ '@nuxt/content/server': '/module/runtime/v3/server/content' })
  })
})
