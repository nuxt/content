// @vitest-environment node
import { gzipSync } from 'node:zlib'
import Database from 'better-sqlite3'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { DatabaseAdapter } from '../../src/types/database'

const { fetchDatabase, initializeSqlite } = vi.hoisted(() => ({
  fetchDatabase: vi.fn<typeof import('../../src/runtime/internal/api').fetchDatabase>(),
  initializeSqlite: vi.fn(),
}))
vi.mock('../../src/runtime/internal/api', () => ({ fetchDatabase }))
vi.mock('@sqlite.org/sqlite-wasm', () => ({ default: initializeSqlite }))
let cacheEnabled = true
vi.mock('#content/manifest', () => ({
  get clientDatabaseCache() { return cacheEnabled },
  checksums: { test: 'v2', other: 'o1' },
  tables: { info: '_content_info', test: '_content_test', other: '_content_other', unversioned: '_content_unversioned' },
  default: {},
}))

const connections: Database.Database[] = []
class MemoryDatabase {
  private connection = new Database(':memory:')

  constructor() {
    connections.push(this.connection)
  }

  exec(query: string | { sql: string, bind?: unknown[], rowMode?: 'object', returnValue?: 'resultRows' }) {
    if (typeof query === 'string') {
      this.connection.exec(query)
      return this
    }
    const statement = this.connection.prepare(query.sql)
    if (query.returnValue === 'resultRows') {
      return statement.raw(query.rowMode !== 'object').all(...(query.bind ?? []))
    }
    statement.run(...(query.bind ?? []))
    return this
  }
}

function createStorage() {
  const values = new Map<string, string>()
  return {
    getItem: vi.fn((key: string) => values.get(key) ?? null),
    setItem: vi.fn((key: string, value: string) => { values.set(key, value) }),
    removeItem: vi.fn((key: string) => { values.delete(key) }),
  }
}

const checksumKey = 'content_checksum_test'
const dumpKey = 'content_collection_test'
const selectRows = 'SELECT title FROM _content_test'
let local: ReturnType<typeof createStorage>
let session: ReturnType<typeof createStorage>
let client: DatabaseAdapter

function compress(text: string) {
  return gzipSync(text).toString('base64')
}

function makeDump(version: string, title: string, options: { collection?: string, ready?: boolean, duplicateHash?: boolean } = {}) {
  const { collection = 'test', ready = true, duplicateHash = false } = options
  const checksumId = `checksum_${collection}`
  const table = `_content_${collection}`
  const hash = `${collection}-${version}`
  const commands = [
    'CREATE TABLE IF NOT EXISTS _content_info (id TEXT PRIMARY KEY, "ready" BOOLEAN, "structureVersion" VARCHAR, "version" VARCHAR, "__hash__" TEXT UNIQUE); -- structure',
    `INSERT INTO _content_info VALUES ('${checksumId}', false, 'schema', '${version}', '${hash}'); -- meta`,
    `DROP TABLE IF EXISTS ${table}; -- structure`,
    `CREATE TABLE IF NOT EXISTS ${table} (id TEXT PRIMARY KEY, "title" VARCHAR, "__hash__" TEXT UNIQUE); -- structure`,
    `INSERT INTO ${table} VALUES ('${collection}/one', '${title}', 'row-hash'); -- row-hash`,
  ]
  if (duplicateHash) commands.push(`INSERT INTO ${table} VALUES ('${collection}/two', 'duplicate', 'row-hash'); -- row-hash`)
  if (ready) commands.push(`UPDATE _content_info SET ready = true WHERE id = '${checksumId}'; -- meta`)
  return compress(JSON.stringify(commands))
}

const freshDump = makeDump('v2', 'fresh')
const staleDump = makeDump('v1', 'stale')
const incompleteDump = makeDump('v2', 'partial', { ready: false })
const duplicateHashDump = makeDump('v2', 'surviving row', { duplicateHash: true })
const otherDump = makeDump('o1', 'other row', { collection: 'other' })
const invalidGzip = 'bm90IGd6aXA='
const invalidJson = compress('[')
const nonStringStatement = compress('["SELECT 1", 0]')

function seedCache(version: string, dump: string) {
  local.setItem(checksumKey, version)
  local.setItem(dumpKey, dump)
  local.setItem.mockClear()
}

function expectEmptyCache() {
  expect(local.getItem(checksumKey)).toBeNull()
  expect(local.getItem(dumpKey)).toBeNull()
}

async function createAdapter(collection = 'test') {
  const { loadDatabaseAdapter } = await import('../../src/runtime/internal/database.client')
  return loadDatabaseAdapter(collection)
}

describe('client collection database cache', () => {
  beforeEach(async () => {
    vi.resetModules()
    cacheEnabled = true
    local = createStorage()
    session = createStorage()
    vi.stubGlobal('window', { localStorage: local, sessionStorage: session })
    vi.stubGlobal('sqlite3ApiConfig', undefined)
    initializeSqlite.mockResolvedValue({ oo1: { DB: MemoryDatabase } })
    fetchDatabase.mockResolvedValue(freshDump)
    client = await createAdapter()
  })

  afterEach(() => {
    for (const connection of connections.splice(0)) connection.close()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    vi.resetAllMocks()
  })

  it('loads a matching, ready cache without fetching or rewriting it', async () => {
    seedCache('v2', makeDump('v2', 'cached'))

    expect(await client.all(selectRows)).toEqual([{ title: 'cached' }])
    expect(fetchDatabase).not.toHaveBeenCalled()
    expect(local.setItem).not.toHaveBeenCalled()
  })

  it('skips persistent storage and reuses the in-memory database when caching is disabled', async () => {
    cacheEnabled = false
    seedCache('v2', makeDump('v2', 'cached'))

    expect(await client.all(selectRows)).toEqual([{ title: 'fresh' }])
    expect(await client.first(selectRows)).toEqual({ title: 'fresh' })
    expect(fetchDatabase).toHaveBeenCalledOnce()
    expect(local.getItem).not.toHaveBeenCalled()
    expect(local.setItem).not.toHaveBeenCalled()
    expect(local.removeItem).not.toHaveBeenCalled()
  })

  it('leaves persistent storage untouched when caching is disabled and the fetched dump is invalid', async () => {
    cacheEnabled = false
    fetchDatabase.mockResolvedValueOnce(invalidJson)

    await expect(client.all(selectRows)).rejects.toThrow()
    expect(local.removeItem).not.toHaveBeenCalled()
    expect(await client.all(selectRows)).toEqual([{ title: 'fresh' }])
    expect(local.setItem).not.toHaveBeenCalled()
  })

  it('fetches and caches the dump when only its checksum marker exists', async () => {
    local.setItem(checksumKey, 'v2')

    expect(await client.all(selectRows)).toEqual([{ title: 'fresh' }])
    expect(fetchDatabase).toHaveBeenCalledExactlyOnceWith(undefined, 'test')
    expect(local.getItem(dumpKey)).toBe(freshDump)
    expect(local.getItem(checksumKey)).toBe('v2')
  })

  it.each([
    ['a stale version', staleDump],
    ['an incomplete import', incompleteDump],
    ['a failed SQL statement followed by a ready marker', duplicateHashDump],
    ['invalid gzip', invalidGzip],
    ['invalid JSON', invalidJson],
    ['non-array JSON', compress('{}')],
    ['a non-string statement', nonStringStatement],
  ])('discards a cache with %s before fetching its replacement', async (_reason, dump) => {
    seedCache('v2', dump)
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    fetchDatabase.mockImplementationOnce(async () => {
      expectEmptyCache()
      return freshDump
    })

    expect(await client.all(selectRows)).toEqual([{ title: 'fresh' }])
    expect(fetchDatabase).toHaveBeenCalledExactlyOnceWith(undefined, 'test')
    expect(warn).toHaveBeenCalledOnce()
    if (dump === duplicateHashDump) expect(log).toHaveBeenCalledWith('Error executing command', expect.any(Error))
    expect(local.getItem(checksumKey)).toBe('v2')
    expect(local.getItem(dumpKey)).toBe(freshDump)
  })

  it.each([dumpKey, checksumKey])('keeps the database usable when writing %s exceeds quota', async (failedKey) => {
    seedCache('v1', staleDump)
    const write = local.setItem.getMockImplementation()!
    const error = new DOMException('Storage is full', 'QuotaExceededError')
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    local.setItem.mockImplementation((key, value) => {
      if (key === failedKey) throw error
      write(key, value)
    })

    expect(await client.all(selectRows)).toEqual([{ title: 'fresh' }])
    expect(log).toHaveBeenCalledWith(expect.any(String), error)
    const writes = [[dumpKey, freshDump], [checksumKey, 'v2']]
    expect(local.setItem.mock.calls).toEqual(failedKey === dumpKey ? writes.slice(0, 1) : writes)
    expect(local.removeItem.mock.calls).toEqual([[checksumKey], [dumpKey], [checksumKey], [dumpKey]])
    expect(local.removeItem.mock.invocationCallOrder[1]).toBeLessThan(local.setItem.mock.invocationCallOrder[0]!)
    expectEmptyCache()

    vi.resetModules()
    local.setItem.mockImplementation(write)
    const reloaded = await createAdapter()
    expect(await reloaded.all(selectRows)).toEqual([{ title: 'fresh' }])
    expect(fetchDatabase).toHaveBeenCalledTimes(2)
    expect(local.getItem(checksumKey)).toBe('v2')
    expect(local.getItem(dumpKey)).toBe(freshDump)
  })

  it.each(['getter', 'method'])('loads from the server when storage %s access is denied', async (access) => {
    const denied = () => {
      throw new DOMException('Storage is blocked', 'SecurityError')
    }
    if (access === 'getter') {
      vi.stubGlobal('window', Object.defineProperties({}, {
        localStorage: { get: denied },
        sessionStorage: { get: denied },
      }))
    }
    else {
      session.getItem.mockImplementation(denied)
      local.getItem.mockImplementation(denied)
      local.setItem.mockImplementation(denied)
    }
    vi.spyOn(console, 'error').mockImplementation(() => {})

    expect(await client.all(selectRows)).toEqual([{ title: 'fresh' }])
    expect(fetchDatabase).toHaveBeenCalledOnce()
    if (access === 'method') expect(local.setItem).toHaveBeenCalledWith(dumpKey, freshDump)
  })

  it('still removes the dump if removing the old marker fails', async () => {
    seedCache('v1', staleDump)
    const remove = local.removeItem.getMockImplementation()!
    local.removeItem.mockImplementation((key) => {
      if (key === checksumKey) throw new DOMException('Storage is blocked', 'SecurityError')
      remove(key)
    })
    vi.spyOn(console, 'error').mockImplementation(() => {})

    expect(await client.all(selectRows)).toEqual([{ title: 'fresh' }])
    expect(local.getItem(dumpKey)).toBeNull()
    expect(local.setItem).not.toHaveBeenCalled()
  })

  it.each([
    { reason: 'a stale version', dump: staleDump, title: 'stale', ready: 1 },
    { reason: 'an incomplete import', dump: incompleteDump, title: 'partial', ready: 0 },
    { reason: 'a failed SQL statement', dump: duplicateHashDump, title: 'surviving row', ready: 1 },
  ])('serves rows from a server dump with $reason and fetches again on reload', async ({ dump, title, ready }) => {
    seedCache('v1', staleDump)
    fetchDatabase.mockResolvedValueOnce(dump)
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})

    expect(await client.all(selectRows)).toEqual([{ title }])
    expect(await client.first('SELECT ready FROM _content_info WHERE id = ?', ['checksum_test'])).toEqual({ ready })
    expect(fetchDatabase).toHaveBeenCalledOnce()
    expect(warn).toHaveBeenCalledOnce()
    if (dump === duplicateHashDump) expect(log).toHaveBeenCalledWith('Error executing command', expect.any(Error))
    expectEmptyCache()
    expect(local.setItem).not.toHaveBeenCalled()

    vi.resetModules()
    const reloaded = await createAdapter()
    expect(await reloaded.all(selectRows)).toEqual([{ title: 'fresh' }])
    expect(fetchDatabase).toHaveBeenCalledTimes(2)
    expect(local.getItem(dumpKey)).toBe(freshDump)
    expect(local.getItem(checksumKey)).toBe('v2')
  })

  it.each([
    ['invalid gzip', invalidGzip],
    ['invalid JSON', invalidJson],
    ['a non-string statement', nonStringStatement],
  ])('rejects a server payload with %s and retries the same adapter', async (_reason, dump) => {
    seedCache('v1', staleDump)
    fetchDatabase.mockResolvedValueOnce(dump)

    await expect(client.all(selectRows)).rejects.toThrow()
    expectEmptyCache()
    expect(await client.all(selectRows)).toEqual([{ title: 'fresh' }])
    expect(fetchDatabase).toHaveBeenCalledTimes(2)
  })

  it('loads an unversioned collection without accessing local storage', async () => {
    fetchDatabase.mockResolvedValueOnce(makeDump('dynamic', 'unversioned row', { collection: 'unversioned' }))
    const unversioned = await createAdapter('unversioned')

    expect(await unversioned.all('SELECT title FROM _content_unversioned')).toEqual([{ title: 'unversioned row' }])
    expect(fetchDatabase).toHaveBeenCalledExactlyOnceWith(undefined, 'unversioned')
    expect(local.getItem).not.toHaveBeenCalled()
    expect(local.setItem).not.toHaveBeenCalled()
    expect(local.removeItem).not.toHaveBeenCalled()
  })

  it('shares the first initialization and fetch between concurrent callers', async () => {
    const results = await Promise.all([client.all(selectRows), client.first(selectRows)])

    expect(results).toEqual([[{ title: 'fresh' }], { title: 'fresh' }])
    expect(initializeSqlite).toHaveBeenCalledOnce()
    expect(fetchDatabase).toHaveBeenCalledOnce()
  })

  it.each(['cache recovery', 'server parse failure'])('isolates concurrent collections during %s', async (scenario) => {
    const recoveringCache = scenario === 'cache recovery'
    seedCache(recoveringCache ? 'v2' : 'v1', staleDump)
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    let releaseTestDump!: (dump: string) => void
    const testDump = new Promise<string>((resolve) => {
      releaseTestDump = resolve
    })
    fetchDatabase.mockImplementation(async (_event, collection) => collection === 'other' ? otherDump : testDump)
    const other = await createAdapter('other')
    const selectOther = 'SELECT title FROM _content_other'
    const otherRows = other.all(selectOther)
    const results = Promise.allSettled([client.all(selectRows), otherRows])

    // Finish the other import first so cleanup of shared metadata is observable.
    try {
      expect(await otherRows).toEqual([{ title: 'other row' }])
    }
    finally {
      releaseTestDump(recoveringCache ? freshDump : invalidJson)
    }
    const [testResult] = await results
    if (recoveringCache) {
      expect(testResult).toEqual({ status: 'fulfilled', value: [{ title: 'fresh' }] })
    }
    else {
      expect(testResult.status).toBe('rejected')
      expectEmptyCache()
      expect(await other.all('SELECT id FROM _content_info')).toEqual([{ id: 'checksum_other' }])
      fetchDatabase.mockResolvedValueOnce(freshDump)
      expect(await client.all(selectRows)).toEqual([{ title: 'fresh' }])
    }

    expect(await other.all(selectOther)).toEqual([{ title: 'other row' }])
    expect(await other.all('SELECT id, version, ready FROM _content_info ORDER BY id')).toEqual([
      { id: 'checksum_other', version: 'o1', ready: 1 },
      { id: 'checksum_test', version: 'v2', ready: 1 },
    ])
    expect(local.getItem('content_checksum_other')).toBe('o1')
    expect(local.getItem('content_collection_other')).toBe(otherDump)
    expect(initializeSqlite).toHaveBeenCalledOnce()
    expect(fetchDatabase).toHaveBeenCalledTimes(recoveringCache ? 2 : 3)
  })

  it('retries after SQLite initialization fails', async () => {
    initializeSqlite.mockRejectedValueOnce(new Error('SQLite unavailable'))
    await expect(client.all(selectRows)).rejects.toThrow('SQLite unavailable')
    expect(await client.all(selectRows)).toEqual([{ title: 'fresh' }])
    expect(initializeSqlite).toHaveBeenCalledTimes(2)
    expect(fetchDatabase).toHaveBeenCalledOnce()
  })

  it('skips both cache and fetch in preview mode', async () => {
    session.setItem('previewToken', 'preview')

    expect(await client.all('SELECT 1 AS preview')).toEqual([{ preview: 1 }])
    expect(local.getItem).not.toHaveBeenCalled()
    expect(fetchDatabase).not.toHaveBeenCalled()
  })
})
