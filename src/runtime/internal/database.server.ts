import { isAbsolute } from 'pathe'
import { decode } from 'ufo'
import type { Connector } from 'db0'
import { decompressSQLDump } from './dump'
import { fetchDatabase } from './api'
import type { ContentEvent } from './event'
import { refineContentFields } from './collection'
import { listTables, pruneUnusedPrefixes, refreshHeartbeat } from './prune'
import type { DatabaseAdapter, RuntimeConfig } from '@nuxt/content'
import { tables, checksums, checksumsStructure } from '#content/manifest'
import localAdapter from '#content/local-adapter'
import { serverFetchContent } from '#content/server-fetch'

let db: Connector
let _adapterPromise: Promise<(opts: unknown) => Connector> | undefined
let _databasePromise: Promise<Connector> | undefined

function getAdapter(): Promise<(opts: unknown) => Connector> {
  if (!_adapterPromise) {
    _adapterPromise = import('#content/adapter').then(m => m.default || m)
  }
  return _adapterPromise
}

async function getDatabase(config: RuntimeConfig['content']): Promise<Connector> {
  if (db) {
    return db
  }

  if (!_databasePromise) {
    _databasePromise = (async () => {
      const { database, localDatabase } = config

      if (import.meta.dev || ['nitro-prerender', 'nitro-dev'].includes(import.meta.preset as string)) {
        return localAdapter(refineDatabaseConfig(localDatabase))
      }

      const adapter = await getAdapter()
      return adapter(refineDatabaseConfig(database))
    })().catch((error) => {
      // Allow a later request to retry initialization after a transient failure.
      _databasePromise = undefined
      throw error
    })
  }

  db = await _databasePromise
  return db
}

export default async function loadDatabaseAdapter(config: RuntimeConfig['content']) {
  await getDatabase(config)

  return <DatabaseAdapter>{
    all: async (sql, params = []) => {
      return db.prepare(sql).all(...params)
        .then(result => (result || []).map((item: unknown) => refineContentFields(sql, item)))
    },
    first: async (sql, params = []) => {
      return db.prepare(sql).get(...params)
        .then(item => item ? refineContentFields(sql, item) : item)
    },
    exec: async (sql, params = []) => {
      return db.prepare(sql).run(...params)
    },
  }
}

const checkDatabaseIntegrity = new Map<string, boolean>()
const integrityCheckPromise = new Map<string, Promise<void>>()
export async function checkAndImportDatabaseIntegrity(event: ContentEvent, collection: string, config: RuntimeConfig['content']): Promise<void> {
  if (!shouldMaintainSharedDatabase(config)) {
    // A running maintenance may invalidate the integrity cache
    if (maintenance) {
      await maintenance
    }
    return _checkAndImportDatabaseIntegrityCached(event, collection, config)
  }

  maintenance = reclaimTablesIfPruned(config).catch((error) => {
    // Retry on the next request rather than in an hour
    nextMaintenanceAt = 0
    console.warn('[@nuxt/content] Failed to check whether the content tables were pruned', error)
  }).then(() => {
    // Workers can't await a promise from a request that has ended
    maintenance = undefined
  })
  await maintenance

  await _checkAndImportDatabaseIntegrityCached(event, collection, config)

  await heartbeatAndPrune(config).catch((error) => {
    console.warn('[@nuxt/content] Failed to prune unused table prefixes', error)
  })
}

async function _checkAndImportDatabaseIntegrityCached(event: ContentEvent, collection: string, config: RuntimeConfig['content']): Promise<void> {
  if (checkDatabaseIntegrity.get(collection) !== false) {
    checkDatabaseIntegrity.set(collection, false)
    if (!integrityCheckPromise.has(collection)) {
      const _integrityCheck = _checkAndImportDatabaseIntegrity(event, collection, checksums[collection]!, checksumsStructure[collection]!, config)
        .then((isValid) => {
          checkDatabaseIntegrity.set(collection, !isValid)
          // Clear in the same turn as the flag update so a retry cannot observe a stale entry
          integrityCheckPromise.delete(collection)
        })
        .catch((error) => {
          console.error('Database integrity check failed', error)
          checkDatabaseIntegrity.set(collection, true)
          integrityCheckPromise.delete(collection)
        })

      integrityCheckPromise.set(collection, _integrityCheck)
    }
  }

  const pending = integrityCheckPromise.get(collection)
  if (pending) {
    await pending
  }
}

async function _checkAndImportDatabaseIntegrity(event: ContentEvent, collection: string, integrityVersion: string, structureIntegrityVersion: string, config: RuntimeConfig['content']) {
  const db = await loadDatabaseAdapter(config)

  const before = await db.first<{ version: string, structureVersion: string, ready: boolean }>(`SELECT * FROM ${tables.info} WHERE id = ?`, [`checksum_${collection}`]).catch((): null => null)

  if (before?.version && !String(before.version)?.startsWith(`${config.databaseVersion}--`)) {
    // database version is not supported, drop the info table
    await db.exec(`DROP TABLE IF EXISTS ${tables.info}`)
    before.version = ''
  }

  const unchangedStructure = before?.structureVersion === structureIntegrityVersion

  if (before?.version) {
    if (before.version === integrityVersion) {
      if (before.ready) {
        // table is already initialized and ready, use it
        return true
      }

      // if another request has already started the initialization of
      // this version of this collection, wait for it to finish
      // then respond that the database is ready
      // NOTE: only wait if the version is the same so if the previous init
      // was interrupted or has failed, it will not block the new init
      await waitUntilDatabaseIsReady(db, collection)

      return true
    }

    // Delete old version -- checksum exists but does not match with bundled checksum
    await db.exec(`DELETE FROM ${tables.info} WHERE id = ?`, [`checksum_${collection}`])

    if (!unchangedStructure) {
      // we need to drop the table and recreate it
      await db.exec(`DROP TABLE IF EXISTS ${tables[collection]}`)
    }
  }

  const dump = await loadDatabaseDump(event, collection).then(decompressSQLDump)
  const dumpLinesHash = dump.map(row => row.split(' -- ').pop())
  let hashesInDb = new Set<string>()

  if (unchangedStructure) {
    // get the list of hash to insert
    const hashListFromTheDump = new Set(dumpLinesHash)

    // get the list of hash in the database
    const hashesInDbRecords = await db.all<{ __hash__: string }>(`SELECT __hash__ FROM ${tables[collection]}`).catch(() => [] as { __hash__: string }[])
    hashesInDb = new Set(hashesInDbRecords.map(r => r.__hash__))

    // get the list of hash to delete
    const hashesToDelete = hashesInDb.difference(hashListFromTheDump)
    if (hashesToDelete.size) {
      await db.exec(`DELETE FROM ${tables[collection]} WHERE __hash__ IN (${Array(hashesToDelete.size).fill('?').join(',')})`, Array.from(hashesToDelete))
    }
  }

  await dump.reduce(async (prev: Promise<void>, sql: string, index: number) => {
    await prev

    // in D1, there is a bug where semicolons and comments can't work together
    // so we need to split the SQL and remove the comment
    // @see https://github.com/cloudflare/workers-sdk/issues/3892
    const hash = dumpLinesHash[index]!
    const statement = sql.substring(0, sql.length - hash.length - 4)

    // If the structure has not changed,
    // skip any insert/update line whose hash is already in the database.
    // If not, since we dropped the table, no record is skipped, insert them all again.
    if (unchangedStructure) {
      // Skip any line that is structure related:
      // since the structure is unchanged
      if (hash === 'structure') {
        return Promise.resolve()
      }

      // Skip any record whose hash is already in the DB:
      // We do not need to insert what is already there
      if (hashesInDb.has(hash)) {
        return Promise.resolve()
      }
    }

    await db.exec(statement).catch((err: Error) => {
      const message = err.message || 'Unknown error'
      console.error(`Failed to execute SQL ${sql}: ${message}`)
    })
  }, Promise.resolve())

  const after = await db.first<{ version: string }>(`SELECT version FROM ${tables.info} WHERE id = ?`, [`checksum_${collection}`]).catch(() => ({ version: '' }))
  return after?.version === integrityVersion
}

let nextMaintenanceAt = 0
let maintenance: Promise<void> | undefined

function shouldMaintainSharedDatabase(config: RuntimeConfig['content']) {
  const prune = config.pruneUnusedPrefixes
  // Development and prerendering use the local database, which is never shared
  if (!prune || import.meta.dev || ['nitro-prerender', 'nitro-dev'].includes(import.meta.preset as string)) {
    return false
  }

  const now = Date.now()
  if (now < nextMaintenanceAt) {
    return false
  }
  // Refresh the heartbeat well within `maxAge`, so a deployment in use is never pruned
  nextMaintenanceAt = now + Math.min(60 * 60 * 1000, prune.maxAge * 1000 / 4)
  return true
}

/**
 * Forget what was already imported when another deployment pruned the tables of this one
 */
async function reclaimTablesIfPruned(config: RuntimeConfig['content']) {
  const db = await loadDatabaseAdapter(config)
  const existing = await listTables(db, config.database.type)

  if (existing.has(tables.info!.toLowerCase())) {
    if (await refreshHeartbeat(db, tables.info!, Date.now())) {
      // Checking the heartbeat and dropping a table are two statements, so a prune can still
      // drop a table that was just imported again
      for (const collection of Object.keys(tables)) {
        if (!existing.has(tables[collection]!.toLowerCase())) {
          await db.exec(`DELETE FROM ${tables.info} WHERE id = ? AND ready = true`, [`checksum_${collection}`])
          checkDatabaseIntegrity.delete(collection)
          integrityCheckPromise.delete(collection)
        }
      }
      return
    }
    // Forgets every checksum, and stops the prune if it is still running
    await db.exec(`DROP TABLE IF EXISTS ${tables.info}`)
  }

  checkDatabaseIntegrity.clear()
  integrityCheckPromise.clear()
}

async function heartbeatAndPrune(config: RuntimeConfig['content']) {
  const db = await loadDatabaseAdapter(config)
  const now = Date.now()
  // On the first run, the info table was only created by the import
  if (!await refreshHeartbeat(db, tables.info!, now)) {
    // Pruned since the check: take the tables back on the next request
    nextMaintenanceAt = 0
    return
  }

  const dropped = await pruneUnusedPrefixes(db, {
    infoTable: tables.info!,
    maxAge: (config.pruneUnusedPrefixes as { maxAge: number }).maxAge * 1000,
    now,
    databaseType: config.database.type,
  })
  if (dropped.length) {
    console.info(`[@nuxt/content] Dropped the tables of unused table prefixes: ${dropped.join(', ')}`)
  }
}

/**
 * Timeout for waiting for another request to finish the database initialization
 */
const REQUEST_TIMEOUT = 90

/**
 * Wait until another request has finished the database initialization
 * @param db - Database adapter
 * @param collection - Collection name
 */
async function waitUntilDatabaseIsReady(db: DatabaseAdapter, collection: string) {
  let iterationCount = 0
  let interval: NodeJS.Timer
  await new Promise((resolve, reject) => {
    interval = setInterval(async () => {
      const row = await db.first<{ ready: boolean }>(`SELECT ready FROM ${tables.info} WHERE id = ?`, [`checksum_${collection}`])
        .catch(() => ({ ready: true }))

      if (row?.ready) {
        clearInterval(interval)
        resolve(0)
      }

      // after timeout is reached, give up and stop the query
      // it has to be that initialization has failed
      if (iterationCount++ > REQUEST_TIMEOUT) {
        clearInterval(interval)
        reject(new Error('Waiting for another database initialization timed out'))
      }
    }, 1000)
  }).catch((e) => {
    throw e
  }).finally(() => {
    if (interval) {
      clearInterval(interval)
    }
  })
}

async function loadDatabaseDump(event: ContentEvent, collection: string): Promise<string> {
  return await fetchDatabase(event, collection, serverFetchContent)
    .catch((e) => {
      console.error('Failed to fetch compressed dump', e)
      return ''
    })
}

/** Decode each UTF-8 code point independently, preserving malformed escapes. */
function decodePathname(pathname: string) {
  // Match one to four bytes; `decode` preserves overlong and invalid code points.
  return pathname.replace(/%(?:[0-7][\da-f]|[cd][\da-f]%[89ab][\da-f]|e[\da-f](?:%[89ab][\da-f]){2}|f[0-4](?:%[89ab][\da-f]){3})/gi, decode)
}

/** The URL of the server entry, which a relative database filename resolves against. */
function getServerEntryURL(): string {
  // Nitro 3 sets `__nitro_main__` when the server starts. Nitro 2 defines `_importMeta_` instead,
  // which Nuxt 5's Nitro 2 compatibility layer also defines but with the URL of the build machine.
  const { _importMeta_, __nitro_main__ } = globalThis as unknown as { _importMeta_?: { url: string }, __nitro_main__?: string }
  return __nitro_main__ || _importMeta_!.url
}

function refineDatabaseConfig(config: RuntimeConfig['content']['database']) {
  if (config.type === 'd1') {
    return { ...config, bindingName: config.bindingName || config.binding }
  }

  if (config.type === 'sqlite') {
    const _config = { ...config } as { path?: string, name?: string }
    if (config.filename === ':memory:') {
      return { name: ':memory:' }
    }

    if ('filename' in config) {
      // URL pathnames stay percent-encoded, so decode them to get a filesystem path.
      // Otherwise a space in a parent directory creates a literal `%20` directory.
      const filename = isAbsolute(config?.filename || '') || config?.filename === ':memory:'
        ? config?.filename
        : decodePathname(new URL(config.filename, getServerEntryURL()).pathname)

      _config.path = process.platform === 'win32' && filename.startsWith('/') ? filename.slice(1) : filename
    }
    return _config
  }

  if (config.type === 'pglite') {
    // PGlite uses dataDir for storage location
    // If no dataDir is provided, it will use in-memory storage
    return {
      dataDir: config.dataDir,
      // Pass through any other PGlite-specific options
      ...config,
    }
  }

  return config
}
