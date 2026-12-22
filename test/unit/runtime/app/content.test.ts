import { createContent } from 'comark-content'
import { afterEach, expect, it, vi } from 'vitest'
import { createContentFromSnapshot, createNuxtContent } from '../../../../src/runtime/app/content'

const { $fetch, tryUseNuxtApp, useRequestFetch } = vi.hoisted(() => ({
  $fetch: vi.fn(),
  tryUseNuxtApp: vi.fn(),
  useRequestFetch: vi.fn(),
}))
vi.mock('#imports', () => ({ $fetch, tryUseNuxtApp, useRequestFetch }))

afterEach(() => vi.resetAllMocks())

it.each([
  ['', '/get/guide'],
  ['/', '/get/guide'],
  ['/preview/42', '/preview/42/get/guide'],
])('reads from %j instead of the browser snapshot', async (basePath, url) => {
  const content = createNuxtContent({ basePath })
  await content.get('/guide')
  expect($fetch).toHaveBeenCalledWith(url, expect.anything())
})

it.each(['', '/', '/preview/42'])('uses the current SSR request on each read from %j', async (basePath) => {
  const preview = createNuxtContent({ basePath })
  tryUseNuxtApp.mockReturnValue({ ssrContext: {} })
  for (const session of ['alice', 'bob']) {
    useRequestFetch.mockReturnValue(vi.fn().mockResolvedValue(session))
    expect(await preview.get('/guide')).toBe(session)
  }
})

it.each(['https://example.org', '//example.org'])('does not forward SSR headers to %s', async (basePath) => {
  tryUseNuxtApp.mockReturnValue({ ssrContext: {} })
  await createNuxtContent({ basePath }).get('/guide')
  expect($fetch).toHaveBeenCalledWith(`${basePath}/get/guide`, expect.anything())
})

it('binds a single browser snapshot by name', () => {
  const content = createContentFromSnapshot(['docs'])
  expect(content.from('docs').name).toBe('docs')
  expect(() => content.from('blog')).toThrow(/blog/)
})

it('skips a single snapshot excluded by the navigation filter', async ({ onTestFinished }) => {
  const docs = createContent('docs', {
    source: { keys: () => ['guide.md'], getItem: () => '# Guide', getItemRaw: () => null },
  })
  const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json(await docs.snapshot()))
  onTestFinished(() => fetch.mockRestore())
  const content = createContentFromSnapshot(['docs'])
  expect(await content.navigation(['blog'])).toEqual([])
  expect(await content.navigation('other-docs')).toEqual([])
  expect(fetch).not.toHaveBeenCalled()
  const tree = await content.from('docs').navigation()
  expect(tree).toMatchObject([{ path: '/guide' }])
  expect(await content.navigation(['blog', 'docs'])).toEqual(tree)
  expect(await content.navigation('')).toEqual(tree)
  expect(await content.navigation()).toEqual(tree)
  expect(fetch).toHaveBeenCalledTimes(1)
})
