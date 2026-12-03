import { join } from 'node:path'
import { describe, it, expect } from 'vitest'
import { resolveAppContentEntry, resolveServerContentEntry, resolveWorkerContentEntry } from '../../../src/build/entry'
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

  it('uses the `app/content.ts` of a layer', async () => {
    const { nuxt, rootDir } = await createProject(['layer/app/content.ts'])
    expect(resolveAppContentEntry(nuxt)).toBe(join(rootDir, 'layer/app/content'))
  })

  it('prefers the project\'s `app/content.ts`', async () => {
    const { nuxt, rootDir } = await createProject(['app/content.ts', 'layer/app/content.ts'])
    expect(resolveAppContentEntry(nuxt)).toBe(join(rootDir, 'app/content'))
  })
})

describe('resolveWorkerContentEntry', () => {
  it('uses the `app/content.worker.ts` of a layer, and prefers the project\'s', async () => {
    const layer = await createProject(['layer/app/content.worker.ts'])
    expect(resolveWorkerContentEntry(layer.nuxt)).toBe(join(layer.rootDir, 'layer/app/content.worker.ts'))
    const project = await createProject(['app/content.worker.ts', 'layer/app/content.worker.ts'])
    expect(resolveWorkerContentEntry(project.nuxt)).toBe(join(project.rootDir, 'app/content.worker.ts'))
  })

  it('finds none without an `app/content.worker.ts`', async () => {
    const { nuxt } = await createProject(['app/content.ts'])
    expect(resolveWorkerContentEntry(nuxt)).toBeUndefined()
  })
})
