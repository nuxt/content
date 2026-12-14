// @vitest-environment node
import { promiseHooks } from 'node:v8'
import { gzipSync } from 'node:zlib'
import { afterEach, describe, expect, test, vi } from 'vitest'
import type { H3Event } from 'h3'
import type { RuntimeConfig } from '@nuxt/content'

vi.mock('#content/manifest', () => ({
  tables: { info: '_content_info', test: '_content_test', other: '_content_other' },
  checksums: { test: 'v1--test', other: 'v1--other' },
  checksumsStructure: { test: 'schema', other: 'schema' },
  default: {},
}))

const config: RuntimeConfig['content'] = {
  version: 'test',
  databaseVersion: 'v1',
  database: { type: 'sqlite', filename: ':memory:' },
  localDatabase: { type: 'sqlite', filename: ':memory:' },
  integrityCheck: true,
}
const ready = { version: 'v1--test', ready: true }

async function setup() {
  const get = vi.fn().mockResolvedValue(ready)
  const run = vi.fn().mockResolvedValue(undefined)
  const fetch = vi.fn().mockResolvedValue(gzipSync('["SELECT 1; -- row"]').toString('base64'))
  vi.doMock('#content/adapter', () => ({ default: () => ({ prepare: () => ({ get, run }) }) }))
  const { checkAndImportDatabaseIntegrity } = await import('../../src/runtime/internal/database.server')

  const owners = new WeakMap<Promise<unknown>, H3Event>()
  const crossRequestAwaits: Promise<unknown>[] = []
  function check(collection = 'test') {
    const event = { headers: new Headers(), $fetch: fetch } as unknown as H3Event
    // A promise belongs to the request whose synchronous call created it.
    // Native await bypasses Promise.prototype.then. Observe its parent promise
    // only during the call, so the test's own awaits aren't counted.
    const stop = promiseHooks.onInit((promise, parent) => {
      owners.set(promise, event)
      if (owners.has(parent) && owners.get(parent) !== event) crossRequestAwaits.push(parent)
    })
    try {
      return checkAndImportDatabaseIntegrity(event, collection, config)
    }
    finally {
      stop()
    }
  }
  return { check, get, run, fetch, crossRequestAwaits }
}

describe('database.server - integrity check promise (issue #3923)', () => {
  afterEach(() => {
    vi.resetModules()
    vi.restoreAllMocks()
  })

  test('shares a promise only while the check is in flight', async () => {
    const { check, get, crossRequestAwaits } = await setup()
    await Promise.all([check(), check()])
    expect(crossRequestAwaits).toHaveLength(1)
    expect(get).toHaveBeenCalledOnce()

    await check()
    expect(crossRequestAwaits).toHaveLength(1)
    expect(get).toHaveBeenCalledOnce()
  })

  test('retries only the collection with a mismatched version and caches the successful retry', async () => {
    const { check, get, run } = await setup()
    const testRows = [null, { version: 'v1--old' }, ready]
    const other = { version: 'v1--other', ready: true }
    get.mockImplementation(async (id: string) => id === 'checksum_other' ? other : testRows.shift())
    await Promise.all([check(), check('other')])
    expect(run).toHaveBeenCalledOnce()
    expect(get).toHaveBeenCalledTimes(3)
    expect(get).toHaveBeenCalledWith('checksum_test')
    expect(get).toHaveBeenCalledWith('checksum_other')

    get.mockClear()
    await Promise.all([check(), check('other')])
    expect(get).toHaveBeenCalledExactlyOnceWith('checksum_test')
    await check()
    expect(get).toHaveBeenCalledOnce()
  })

  test('retries after an exception during import and caches the successful retry', async () => {
    const { check, get, fetch } = await setup()
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    get.mockResolvedValueOnce(null)
    fetch.mockResolvedValueOnce(gzipSync('[').toString('base64'))
    await check()
    expect(log).toHaveBeenCalledWith('Database integrity check failed', expect.any(SyntaxError))

    await check()
    expect(get).toHaveBeenCalledTimes(2)
    await check()
    expect(get).toHaveBeenCalledTimes(2)
  })
})
