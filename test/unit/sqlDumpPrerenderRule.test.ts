import { describe, expect, test } from 'vitest'
import { shouldPrerenderCollectionDump } from '../../src/utils/route-rules'

const dumpRoute = '/__nuxt_content/content/sql_dump.txt'

describe('shouldPrerenderCollectionDump', () => {
  test('defaults to true when no routeRules are set', () => {
    expect(shouldPrerenderCollectionDump(dumpRoute)).toBe(true)
    expect(shouldPrerenderCollectionDump(dumpRoute, {}, {})).toBe(true)
  })

  test('respects global /** prerender: false in routeRules or nitro.routeRules', () => {
    expect(shouldPrerenderCollectionDump(dumpRoute, { '/**': { prerender: false } })).toBe(false)
    expect(shouldPrerenderCollectionDump(dumpRoute, {}, { '/**': { prerender: false } })).toBe(false)
  })

  test('respects /__nuxt_content/** prerender: false and unrelated rules remain true', () => {
    expect(shouldPrerenderCollectionDump(dumpRoute, { '/__nuxt_content/**': { prerender: false } })).toBe(false)
    expect(shouldPrerenderCollectionDump(dumpRoute, { '/__nuxt_content/*/sql_dump.txt': { prerender: false } })).toBe(false)
    expect(shouldPrerenderCollectionDump(dumpRoute, { '/blog/**': { prerender: false } })).toBe(true)
  })

  test('does not let rule without prerender override /** { prerender: false }', () => {
    expect(shouldPrerenderCollectionDump(
      dumpRoute,
      {
        '/**': { prerender: false },
        '/__nuxt_content/**': { cache: false },
      },
    )).toBe(false)
  })

  test('allows more specific rules and nitro.routeRules overrides to opt back in', () => {
    expect(shouldPrerenderCollectionDump(
      dumpRoute,
      {
        '/**': { prerender: false },
        '/__nuxt_content/**': { prerender: true },
      },
    )).toBe(true)

    expect(shouldPrerenderCollectionDump(
      dumpRoute,
      {
        '/__nuxt_content/**': { prerender: false },
        [dumpRoute]: { prerender: true },
      },
    )).toBe(true)

    expect(shouldPrerenderCollectionDump(
      dumpRoute,
      { '/**': { prerender: true } },
      { '/**': { prerender: false } },
    )).toBe(false)
  })
})
