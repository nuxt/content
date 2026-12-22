import { afterEach, expect, it, vi } from 'vitest'
import { createNuxtContent } from '../../../../src/runtime/app/content'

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
