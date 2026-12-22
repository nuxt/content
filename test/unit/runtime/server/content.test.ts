import { buildArtifact } from 'comark-content'
import fs from 'comark-content/sources/fs'
import { describe, expect, it, vi } from 'vitest'
import { createNuxtContent } from '../../../../src/runtime/server/content'

vi.mock('#content/highlight', () => ({ highlight: undefined }))
const getItem = vi.fn()
vi.mock('#content/storage', () => ({ useStorage: () => ({ getItem }) }))

it('directs v4 callers with a source map to createNuxtContentHub', () => {
  // @ts-expect-error Only the v3 compatibility layer accepts a source map.
  expect(() => createNuxtContent({ sources: { docs: fs('docs') } })).toThrow('createNuxtContentHub')
})

describe.each(['manifest', 'snapshot'] as const)('prerendered %s', (kind) => {
  it.each([
    [undefined, undefined, 'build'],
    [undefined, 'a', 'build'],
    ['b', 'b', 'build'],
    ['b', 'a', 'preview'],
    ['b', undefined, 'preview'],
  ])('reads ref %s with artifact ref %s from %s', async (pin, ref, expected) => {
    const source = (page: string) => ({ keys: () => [`${page}.md`], getItem: () => '# Page', getItemRaw: () => null })
    getItem.mockResolvedValue(null)
    const build = createNuxtContent({ name: 'docs', source: source('build') })
    const artifact = await buildArtifact(kind, JSON.stringify({ ...await build[kind](), ref }))
    getItem.mockImplementation(key => key === `docs/${kind}.json` ? { ...artifact, ref } : null)

    const base = createNuxtContent({ name: 'docs', source: { ...source('main'), withRef: () => source('preview') } })
    const instance = pin ? base.withRef(pin) : base
    expect(Object.keys((await instance.manifest()).items)).toEqual([`/${expected}`])
  })
})
