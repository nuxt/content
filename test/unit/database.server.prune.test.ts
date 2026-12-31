// @vitest-environment node
import { promiseHooks } from 'node:v8'
import Database from 'better-sqlite3'
import { PGlite } from '@electric-sql/pglite'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { DatabaseAdapter, RuntimeConfig } from '../../src/types'
import { HEARTBEAT_ID, PRUNED, pruneUnusedPrefixes, refreshHeartbeat } from '../../src/runtime/internal/prune'

const HOUR = 60 * 60 * 1000
const INFO_COLUMNS = '("id" TEXT PRIMARY KEY, "version" VARCHAR, "structureVersion" VARCHAR, "ready" BOOLEAN)'

vi.mock('#content/manifest', () => ({
  default: {},
  tables: { docs: '_a_docs', info: '_a_info' },
  checksums: { docs: 'v1--docs' },
  checksumsStructure: { docs: 'structure' },
}))
vi.mock('#content/local-adapter', () => ({ default: vi.fn() }))
vi.mock('#content/server-fetch', () => ({ serverFetchContent: vi.fn() }))
vi.mock('../../src/runtime/internal/api', () => ({ fetchDatabase: async () => '' }))
vi.mock('../../src/runtime/internal/dump', () => ({
  decompressSQLDump: async () => [
    `CREATE TABLE IF NOT EXISTS _a_info ${INFO_COLUMNS}; -- structure`,
    'INSERT INTO _a_info VALUES (\'checksum_docs\', \'v1--docs\', \'structure\', false); -- meta',
    'DROP TABLE IF EXISTS _a_docs; -- structure',
    'CREATE TABLE _a_docs ("id" TEXT PRIMARY KEY, "__hash__" TEXT); -- structure',
    'UPDATE _a_info SET ready = true WHERE id = \'checksum_docs\'; -- meta',
  ],
}))

describe('checkAndImportDatabaseIntegrity with pruneUnusedPrefixes', () => {
  let sqlite: Database.Database
  let failOn: string | undefined
  let query: () => Promise<void>

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.resetModules()
    failOn = undefined
    sqlite = new Database(':memory:')
    vi.doMock('#content/adapter', () => ({
      default: () => ({
        prepare: (sql: string) => {
          if (failOn && sql.startsWith(failOn)) throw new Error('database is locked')
          const statement = sqlite.prepare(sql)
          return {
            all: async (...params: unknown[]) => statement.all(...params),
            get: async (...params: unknown[]) => statement.get(...params),
            run: async (...params: unknown[]) => statement.run(...params),
          }
        },
      }),
    }))
    const { checkAndImportDatabaseIntegrity } = await import('../../src/runtime/internal/database.server')
    const config = { database: { type: 'sqlite', filename: ':memory:' }, databaseVersion: 'v1', pruneUnusedPrefixes: { maxAge: 7 * 24 * 60 * 60 } } as unknown as RuntimeConfig['content']
    query = () => checkAndImportDatabaseIntegrity({} as never, 'docs', config)

    await query()
    vi.advanceTimersByTime(2 * HOUR)
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
    sqlite.close()
  })

  const exists = (table: string) => Boolean(sqlite.prepare('SELECT 1 FROM sqlite_master WHERE name = ?').get(table))

  test('imports again after a complete prune', async () => {
    sqlite.exec('DROP TABLE _a_docs; DROP TABLE _a_info')
    await query()
    expect(exists('_a_docs')).toBe(true)
  })

  test('imports again when it is being pruned', async () => {
    sqlite.prepare('UPDATE _a_info SET version = ? WHERE id = ?').run(PRUNED, HEARTBEAT_ID)
    sqlite.exec('DROP TABLE _a_docs')
    await query()
    expect(exists('_a_docs')).toBe(true)
  })

  test('imports again when only the collection table is missing', async () => {
    sqlite.exec('DROP TABLE _a_docs')
    await query()
    expect(exists('_a_docs')).toBe(true)
  })

  test('never awaits the maintenance of a previous request', async () => {
    const previous = new WeakSet<Promise<unknown>>()
    const stopRecording = promiseHooks.onInit(promise => previous.add(promise))
    await query()
    stopRecording()

    let awaited = 0
    const stop = promiseHooks.onInit((_, parent) => {
      if (parent && previous.has(parent)) awaited++
    })
    const next = query()
    stop()
    await next
    expect(awaited).toBe(0)
  })

  test('keeps the info table when the heartbeat can\'t be written', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    failOn = 'INSERT INTO _a_info'
    await query()
    expect(warn).toHaveBeenCalled()
    expect(sqlite.prepare('SELECT id FROM _a_info WHERE id = ?').get('checksum_docs')).toBeTruthy()
  })
})

test('prunes camelCase collections on Postgres', async () => {
  const pg = new PGlite()
  const run = async (sql: string, params: unknown[] = []) => {
    let i = 0
    return (await pg.query(sql.replace(/\?/g, () => `$${++i}`), params)).rows
  }
  const db = {
    exec: run,
    all: run,
    first: async (sql: string, params?: unknown[]) => (await run(sql, params))[0],
  } as unknown as DatabaseAdapter

  await pg.exec(`CREATE TABLE _Old_info ${INFO_COLUMNS}; CREATE TABLE _Old_blogPosts (id TEXT); INSERT INTO _Old_info VALUES ('checksum_blogPosts', 'v', 's', true)`)
  await refreshHeartbeat(db, '_Old_info', 0)

  expect(await pruneUnusedPrefixes(db, { infoTable: '_a_info', maxAge: HOUR, now: 2 * HOUR, databaseType: 'postgresql' })).toEqual(['_old_blogposts', '_old_info'])
  await pg.close()
})
