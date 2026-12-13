import { mkdir } from 'node:fs/promises'
import type { Connector } from 'db0'
import type { Resolver } from '@nuxt/kit'
import cloudflareD1Connector from 'db0/connectors/cloudflare-d1'
import { isAbsolute, join, dirname } from 'pathe'
import { isWebContainer } from '@webcontainer/env'
import type { CacheEntry, D1DatabaseConfig, LocalDevelopmentDatabase, ResolvedCollection, SqliteDatabaseConfig } from '../types'
import type { ModuleOptions, SQLiteConnector } from '../types/module'
import { generateCollectionInsert, generateCollectionTableDefinition } from './collection'
import { isNodeSqliteAvailable, ensurePackageInstalled } from './dependencies'

/**
 * Database version is used to identify schema changes
 * and drop the info table when the version is not supported
 */
export const databaseVersion = 'v3.5.0'

export async function refineDatabaseConfig(database: ModuleOptions['database'], opts: { rootDir: string, updateSqliteFileName?: boolean }) {
  if (database.type === 'd1') {
    if (!('bindingName' in database)) {
      // @ts-expect-error bindingName
      database.bindingName = database.binding
    }
  }

  if (database.type === 'sqlite') {
    const path = isAbsolute(database.filename)
      ? database.filename
      : join(opts.rootDir, database.filename)
    await mkdir(dirname(path), { recursive: true }).catch(() => {})

    if (opts.updateSqliteFileName) {
      database.filename = path
    }
  }
}

export async function resolveDatabaseAdapter(adapter: 'sqlite' | 'bunsqlite' | 'postgres' | 'postgresql' | 'libsql' | 'd1' | 'nodesqlite' | 'pglite', opts: { resolver: Resolver, sqliteConnector?: SQLiteConnector }) {
  const databaseConnectors = {
    nodesqlite: 'db0/connectors/node-sqlite',
    bunsqlite: opts.resolver.resolve('./runtime/internal/connectors/bun-sqlite'),
    postgres: 'db0/connectors/postgresql', // legacy
    postgresql: 'db0/connectors/postgresql',
    libsql: 'db0/connectors/libsql/node',
    d1: 'db0/connectors/cloudflare-d1',
    pglite: 'db0/connectors/pglite',
  }

  adapter = adapter || 'sqlite'
  if (adapter === 'sqlite') {
    return await findBestSqliteAdapter({ sqliteConnector: opts.sqliteConnector, resolver: opts.resolver })
  }

  return databaseConnectors[adapter]
}

async function getDatabase(database: SqliteDatabaseConfig | D1DatabaseConfig, opts: { sqliteConnector?: SQLiteConnector }): Promise<Connector> {
  if (database.type === 'd1') {
    return cloudflareD1Connector({ bindingName: database.bindingName })
  }

  return import(await findBestSqliteAdapter(opts))
    .then((m) => {
      const connector = (m.default || m) as (config: unknown) => Connector
      return connector({ path: database.filename })
    })
}

const cacheCollection = {
  tableName: '_development_cache',
  extendedSchema: {
    $schema: 'http://json-schema.org/draft-07/schema#',
    $ref: '#/definitions/cache',
    definitions: {
      cache: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          value: { type: 'string' },
          checksum: { type: 'string' },
        },
        required: ['id', 'value', 'checksum'],
      },
    },
  },
  fields: {
    id: 'string',
    value: 'string',
    checksum: 'string',
  },
} as unknown as ResolvedCollection

const _localDatabase = new Map<string, Promise<Connector>>()
export async function getLocalDatabase(database: SqliteDatabaseConfig | D1DatabaseConfig, { connector, sqliteConnector }: { connector?: Connector, nativeSqlite?: boolean, sqliteConnector?: SQLiteConnector } = {}): Promise<LocalDevelopmentDatabase> {
  const databaseLocation = database.type === 'sqlite' ? database.filename : database.bindingName
  async function initialize() {
    const db = connector || await getDatabase(database, { sqliteConnector })
    let dropCacheTable
    try {
      dropCacheTable = await db.prepare('SELECT * FROM _development_cache WHERE id = ?')
        .get('__DATABASE_VERSION__').then(row => (row as unknown as { value: string })?.value !== databaseVersion)
    }
    catch {
      dropCacheTable = true
    }

    const initQueries = generateCollectionTableDefinition(cacheCollection, { drop: Boolean(dropCacheTable) })
    for (const query of initQueries.split('\n')) {
      await db.exec(query)
    }
    // Initialize the database version
    if (dropCacheTable) {
      await db.exec(generateCollectionInsert(cacheCollection, { id: '__DATABASE_VERSION__', value: databaseVersion, checksum: databaseVersion }).queries[0]!)
    }

    return db
  }

  let pending = _localDatabase.get(databaseLocation)
  if (!pending) {
    pending = initialize()
    _localDatabase.set(databaseLocation, pending)
  }

  const db = await pending.catch((error) => {
    if (_localDatabase.get(databaseLocation) === pending) {
      _localDatabase.delete(databaseLocation)
    }
    throw error
  })

  const fetchDevelopmentCache = async () => {
    const result = await db.prepare('SELECT * FROM _development_cache').all() as CacheEntry[]
    return Object.fromEntries(result.map(cur => [cur.id, cur]))
  }

  const fetchDevelopmentCacheForKey = async (id: string) => {
    return await db.prepare('SELECT * FROM _development_cache WHERE id = ?').get(id) as CacheEntry | undefined
  }

  const insertDevelopmentCache = async (id: string, value: string, checksum: string) => {
    await deleteDevelopmentCache(id)
    const insert = generateCollectionInsert(cacheCollection, { id, value, checksum })
    for (const query of insert.queries) {
      await db.exec(query)
    }
  }

  const deleteDevelopmentCache = async (id: string) => {
    await db.prepare(`DELETE FROM _development_cache WHERE id = ?`).run(id)
  }

  const supportsTransactions = database.type !== 'd1'
  const insertDevelopmentCacheBatch = async (entries: CacheEntry[]) => {
    if (!entries.length) {
      return
    }
    if (supportsTransactions) {
      await db.exec('BEGIN TRANSACTION')
    }
    try {
      for (const { id, value, checksum } of entries) {
        await insertDevelopmentCache(id, value, checksum)
      }
      if (supportsTransactions) {
        await db.exec('COMMIT')
      }
    }
    catch (error) {
      if (supportsTransactions) {
        try {
          await db.exec('ROLLBACK')
        }
        catch {
          // Preserve the original write or commit error.
        }
      }
      throw error
    }
  }

  const dropContentTables = async (prefix: string, collections: string[]) => {
    // Match exact names, never `startsWith(prefix)`: another build sharing this database may use
    // a longer prefix (`_preview_feat_` / `_preview_feat_x_`), and a prefix like `_` would match
    // `_development_cache`. The info table lists the collections of the previous build, so tables
    // of removed collections are dropped too.
    const infoTable = `${prefix}info`
    const previous = await db.prepare(`SELECT id FROM ${infoTable} WHERE id LIKE ?`).all('checksum_%')
      .catch(() => []) as { id: string }[]
    const names = new Set([
      ...collections,
      ...previous.map(({ id }) => String(id)).filter(id => id.startsWith('checksum_')).map(id => id.slice('checksum_'.length)),
    ])
    const tables = new Set((await db.prepare('SELECT name FROM sqlite_master WHERE type = ?').all('table') as { name: string }[]).map(t => t.name))

    for (const name of [...names].map(name => `${prefix}${name}`).filter(t => t !== infoTable)) {
      if (tables.has(name) && name !== '_development_cache' && /^\w+$/.test(name)) {
        await db.exec(`DROP TABLE ${name}`)
      }
    }
    if (tables.has(infoTable)) {
      await db.exec(`DROP TABLE ${infoTable}`)
    }
  }

  return {
    database: db,
    async exec(sql: string) {
      db.exec(sql)
    },
    close() {
      if (_localDatabase.get(databaseLocation) === pending) {
        _localDatabase.delete(databaseLocation)
      }
    },
    fetchDevelopmentCache,
    fetchDevelopmentCacheForKey,
    insertDevelopmentCache,
    insertDevelopmentCacheBatch,
    deleteDevelopmentCache,
    dropContentTables,
    supportsTransactions, // D1 uses batch() instead
  }
}

async function findBestSqliteAdapter(opts: { sqliteConnector?: SQLiteConnector, resolver?: Resolver }) {
  if (opts.sqliteConnector === 'bun') {
    if (!process.versions.bun) {
      console.warn('[nuxt/content] `sqliteConnector: \'bun\'` targets Bun runtime — the build-time database will use a Node.js-compatible fallback.')
    }
    return opts.resolver ? opts.resolver.resolve('./runtime/internal/connectors/bun-sqlite') : 'db0/connectors/bun-sqlite'
  }

  if (opts.sqliteConnector === 'native' && isNodeSqliteAvailable()) {
    return opts.resolver ? opts.resolver.resolve('./runtime/internal/connectors/node-sqlite') : 'db0/connectors/node-sqlite'
  }

  if (opts.sqliteConnector === 'sqlite3') {
    return 'db0/connectors/sqlite3'
  }

  if (opts.sqliteConnector === 'better-sqlite3') {
    await ensurePackageInstalled('better-sqlite3')

    return 'db0/connectors/better-sqlite3'
  }

  // Auto-detect Bun runtime when no explicit connector is set
  if (process.versions.bun) {
    return opts.resolver ? opts.resolver.resolve('./runtime/internal/connectors/bun-sqlite') : 'db0/connectors/bun-sqlite'
  }

  if (isWebContainer()) {
    await ensurePackageInstalled('sqlite3')

    return 'db0/connectors/sqlite3'
  }

  await ensurePackageInstalled('better-sqlite3')

  return 'db0/connectors/better-sqlite3'
}
