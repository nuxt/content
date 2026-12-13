import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { getContext } from 'unctx'
import { z } from 'zod'
import { z as z4 } from 'zod/v4'

const SINGLETON_KEY = Symbol.for('@nuxt/content:validators-context')

function resetValidatorsContext() {
  getContext('@nuxt/content:validators-context').unset()
  Reflect.deleteProperty(globalThis as Record<symbol, unknown>, SINGLETON_KEY)
}

describe('validator registry', () => {
  beforeEach(() => {
    vi.resetModules()
    resetValidatorsContext()
  })

  afterEach(() => {
    vi.doUnmock('pkg-types')
    vi.restoreAllMocks()
    resetValidatorsContext()
  })

  test('preserves initialized validators across duplicate module evaluations', async () => {
    const { initiateValidatorsContext } = await import('../../src/utils/dependencies.ts?deps=primary')
    await initiateValidatorsContext()

    const { default: useContextA } = await import('../../src/utils/context.ts?ctx=a')
    const { default: useContextB } = await import('../../src/utils/context.ts?ctx=b')

    const contextA = useContextA()
    const contextB = useContextB()

    expect(contextA).toBe(contextB)
    expect(() => contextB.get('zod3').toJSONSchema(z.object({ title: z.string() }), '__SCHEMA__')).not.toThrow()
  })

  test('registers zod4 without loading zod3 when zod-to-json-schema is missing', async () => {
    vi.doMock('pkg-types', async (importOriginal) => {
      const actual = await importOriginal<typeof import('pkg-types')>()
      return {
        ...actual,
        resolvePackageJSON: vi.fn(async (id: string, opts?: Parameters<typeof actual.resolvePackageJSON>[1]) => {
          if (id === 'zod-to-json-schema') {
            throw new Error('Cannot find package zod-to-json-schema')
          }
          return actual.resolvePackageJSON(id, opts)
        }),
      }
    })

    const { initiateValidatorsContext } = await import('../../src/utils/dependencies.ts?deps=no-zod3')
    await initiateValidatorsContext()

    const { default: useContext } = await import('../../src/utils/context.ts?ctx=no-zod3')
    const context = useContext()

    expect(() => context.get('zod4').toJSONSchema(z4.object({ title: z4.string() }), '__SCHEMA__')).not.toThrow()
    expect(() => context.get('zod3').toJSONSchema(z.object({ title: z.string() }), '__SCHEMA__')).toThrow('zod-to-json-schema')
  })
})
