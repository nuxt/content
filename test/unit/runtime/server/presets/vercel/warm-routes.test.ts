import { expect, it, vi } from 'vitest'

const refresh = {
  from: 'c1',
  to: 'c2',
  changed: ['/guide'],
  removed: [],
  navigation: true,
  tags: ['content:path:/guide', 'content:navigation:default'],
  urls: { purge: ['/__nuxt_content/get/guide'], warm: ['/__nuxt_content/at/c2/snapshot/default.json'] },
}
const instance = (name: string, list: () => Promise<{ path: string }[]>) => ({
  name,
  getSource: () => ({ followRef: {} }),
  refresh: async () => structuredClone(refresh),
  list,
})

const mocks = vi.hoisted(() => ({ content: undefined as unknown }))
vi.mock('#content/server', () => mocks)
vi.mock('nuxt/server', () => ({ matchRouteRules: () => ({}), useRuntimeConfig: () => ({ app: { baseURL: '/' } }) }))

const { default: plugin } = await import('../../../../../../src/runtime/server/presets/vercel/warm-routes')

it('returns the refresh result when listing the pages to warm fails', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  const broken = instance('default', () => Promise.reject(new Error('unreachable cache')))
  mocks.content = broken
  plugin()
  expect(await broken.refresh()).toEqual(refresh)
})

it('warms only the refreshed instance\'s pages when its navigation changes in a hub', async () => {
  const cli = instance('cli', async () => [{ path: '/cli' }, { path: '/cli/guide' }, { path: '/cli/_partial' }])
  const blog = instance('blog', async () => [{ path: '/blog' }, { path: '/blog/post' }])
  mocks.content = { from: () => {}, instances: [cli, blog] }
  plugin()
  expect((await cli.refresh()).urls.warm).toEqual([...refresh.urls.warm, '/cli', '/cli/guide'])
})
