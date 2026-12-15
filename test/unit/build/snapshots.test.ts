import type { Nuxt } from 'nuxt/schema'
import { expect, it, vi } from 'vitest'
import { setupSnapshots } from '../../../src/build/snapshots'

it('versions only sources with a recorded commit, even for names inherited from Object', () => {
  const hook = vi.fn()
  const nuxt = { options: { buildDir: '.nuxt' }, hook } as unknown as Nuxt
  setupSnapshots(nuxt, ['constructor', 'docs'], { isPublic: true, buildCommits: { docs: 'd1' } })

  const hooks = { hook: vi.fn() }
  hook.mock.calls[0]![1]({ options: { serverAssets: [], routeRules: {} }, hooks })
  const routes = new Set<string>()
  hooks.hook.mock.calls.find(([name]) => name === 'prerender:routes')![1](routes)
  expect(routes).toContain('/__nuxt_content/snapshot/constructor.json')
  expect(routes).toContain('/__nuxt_content/at/d1/snapshot/docs.json')
})
