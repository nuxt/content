import fs from 'comark-content/sources/fs'
import json from 'comark-content/plugins/json'
import yaml from 'comark-content/plugins/yaml'
import { expect, expectTypeOf, it, vi } from 'vitest'
import { createNuxtContent } from '../../../../src/runtime/server/content'

vi.mock('#content/highlight', () => ({ highlight: undefined }))

it('applies source options only to the named instance', () => {
  const shared = yaml()
  const local = json()
  const content = createNuxtContent({
    plugins: [shared],
    cache: false,
    sources: {
      docs: fs('docs'),
      blog: { source: fs('blog'), plugins: [local], cache: {}, markdown: { linkify: false } },
    },
  })

  const docs = content.from('docs').options
  const blog = content.from('blog').options
  expectTypeOf(content.from('blog').refresh).returns.resolves.toHaveProperty('changed').toEqualTypeOf<string[]>()
  expect(docs.plugins).toEqual([shared])
  expect(blog.plugins).toEqual([shared, local])
  expect(docs.cache).toBe(false)
  expect(blog.cache).toEqual({})
  expect(docs.markdown?.plugins).toContainEqual(expect.objectContaining({ name: 'linkify' }))
  expect(blog.markdown?.plugins).not.toContainEqual(expect.objectContaining({ name: 'linkify' }))
})
