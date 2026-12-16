import { expect, it, vi } from 'vitest'

const refresh = {
  from: 'c1',
  to: 'c2',
  changed: ['/guide'],
  removed: [],
  navigation: true,
  tags: ['content:path:/guide', 'content:navigation'],
  urls: { purge: ['/__nuxt_content/get/guide'], warm: ['/__nuxt_content/at/c2/snapshot/default.json'] },
}
const instance = {
  name: 'default',
  getSource: () => ({ followRef: {} }),
  refresh: async () => structuredClone(refresh),
  list: async () => { throw new Error('unreachable cache') },
}

vi.mock('#content/server', () => ({ content: instance }))
vi.mock('nuxt/server', () => ({ matchRouteRules: () => ({}), useRuntimeConfig: () => ({ app: { baseURL: '/' } }) }))

it('returns the refresh result when listing the pages to warm fails', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  const { default: plugin } = await import('../../../../../../src/runtime/server/presets/vercel/warm-routes')
  plugin()
  expect(await instance.refresh()).toEqual(refresh)
})
