import { describe, expect, it, vi } from 'vitest'
import queryHandler from '../../src/runtime/api/query.post'
import legacyQueryHandler from '../../src/runtime/api/query.post.legacy'

const { loadDatabaseAdapter } = vi.hoisted(() => ({
  loadDatabaseAdapter: vi.fn(),
}))

vi.mock('nuxt/server', () => ({
  createError: (options: { status: number, statusText: string }) => Object.assign(new Error(options.statusText), options),
  defineEventHandler: (handler: unknown) => handler,
  getRequestHeader: () => undefined,
  getRouterParam: () => 'test',
  readBody: async () => ({ sql: '' }),
  useRuntimeConfig: () => ({ app: { baseURL: '/' }, content: {} }),
}))

vi.mock('h3', async importOriginal => ({
  ...await importOriginal<typeof import('h3')>(),
  getHeader: () => undefined,
  getRouterParam: () => 'test',
  readBody: async () => ({ sql: '' }),
}))

vi.mock('nitropack/runtime', () => ({
  useRuntimeConfig: () => ({ content: {} }),
}))

vi.mock('../../src/runtime/internal/database.server', () => ({
  default: loadDatabaseAdapter,
  checkAndImportDatabaseIntegrity: vi.fn(),
}))

describe('query validation responses', () => {
  it('returns 400 for an empty query in the web handler', async () => {
    await expect(queryHandler({} as Parameters<typeof queryHandler>[0])).rejects.toMatchObject({
      status: 400,
      data: { message: 'Invalid query: Query cannot be empty' },
    })
    expect(loadDatabaseAdapter).not.toHaveBeenCalled()
  })

  it('returns 400 for an empty query in the legacy handler', async () => {
    await expect(legacyQueryHandler({} as Parameters<typeof legacyQueryHandler>[0])).rejects.toMatchObject({
      statusCode: 400,
      data: { message: 'Invalid query: Query cannot be empty' },
    })
    expect(loadDatabaseAdapter).not.toHaveBeenCalled()
  })
})
