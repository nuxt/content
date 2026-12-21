import fs from 'comark-content/sources/fs'
import { expect, it, vi } from 'vitest'
import { createNuxtContent } from '../../../../src/runtime/server/content'

vi.mock('#content/highlight', () => ({ highlight: undefined }))

it('directs v4 callers with a source map to createNuxtContentHub', () => {
  // @ts-expect-error Only the v3 compatibility layer accepts a source map.
  expect(() => createNuxtContent({ sources: { docs: fs('docs') } })).toThrow('createNuxtContentHub')
})
