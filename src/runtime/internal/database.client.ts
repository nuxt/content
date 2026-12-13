import type { Database } from '@sqlite.org/sqlite-wasm'
import { decompressSQLDump } from './dump'
import { refineContentFields } from './collection'
import { fetchDatabase } from './api'
import { createYielder } from './utils'
import type { DatabaseAdapter, DatabaseBindParams } from '@nuxt/content'
import { checksums, clientDatabaseCache, tables } from '#content/manifest'

let db: Database
let initPromise: Promise<Database> | undefined
const loadedCollections = new Set<string>()
const dbPromises = new Map<string, Promise<Database>>()

export function loadDatabaseAdapter<T>(collection: T): DatabaseAdapter {
  async function loadAdapter(collection: T) {
    const collectionKey = String(collection)
    if (!db) {
      const pending = initPromise ??= initializeDatabase()
      try {
        await pending
      }
      finally {
        if (initPromise === pending) initPromise = undefined
      }
    }
    if (!loadedCollections.has(collectionKey)) {
      let pending = dbPromises.get(collectionKey)
      if (!pending) {
        pending = loadCollectionDatabase(collectionKey)
        dbPromises.set(collectionKey, pending)
      }
      try {
        await pending
        loadedCollections.add(collectionKey)
      }
      finally {
        if (dbPromises.get(collectionKey) === pending) dbPromises.delete(collectionKey)
      }
    }

    return db
  }

  return {
    all: async <T>(sql: string, params?: DatabaseBindParams) => {
      await loadAdapter(collection)

      return db
        .exec({ sql, bind: params, rowMode: 'object', returnValue: 'resultRows' })
        .map(row => refineContentFields(sql, row) as T)
    },
    first: async <T>(sql: string, params?: DatabaseBindParams) => {
      await loadAdapter(collection)

      return refineContentFields(
        sql,
        db
          .exec({ sql, bind: params, rowMode: 'object', returnValue: 'resultRows' })
          .shift(),
      ) as T
    },
    exec: async (sql: string, params?: DatabaseBindParams) => {
      await loadAdapter(collection)

      await db.exec({ sql, bind: params })
    },
  }
}

async function initializeDatabase() {
  if (!db) {
    const sqlite3InitModule = await import('@sqlite.org/sqlite-wasm').then(m => m.default)
    // @ts-expect-error sqlite3ApiConfig is not defined in the module
    globalThis.sqlite3ApiConfig = {
      // overriding default log function allows to avoid error when logger are dropped in build.
      // For example `nuxt-security` module drops logger in production build by default.
      silent: true,
      debug: (...args: unknown[]) => console.debug(...args),
      warn: (...args: unknown[]) => {
        if (String(args[0]).includes('OPFS sqlite3_vfs')) {
          return
        }
        console.warn(...args)
      },
      error: (...args: unknown[]) => console.error(...args),
      log: (...args: unknown[]) => console.log(...args),
    }
    const sqlite3 = await sqlite3InitModule()
    db = new sqlite3.oo1.DB()
  }
  return db
}

function hasPreviewToken() {
  try {
    return Boolean(window.sessionStorage.getItem('previewToken'))
  }
  catch {
    return false
  }
}

function readLocalCache(checksumKey: string, dumpKey: string, expectedVersion: string | undefined) {
  if (!expectedVersion) return null
  try {
    const storage = window.localStorage
    return storage.getItem(checksumKey) === expectedVersion ? storage.getItem(dumpKey) : null
  }
  catch {
    return null
  }
}

function clearLocalCache(checksumKey: string, dumpKey: string) {
  for (const key of [checksumKey, dumpKey]) {
    try {
      window.localStorage.removeItem(key)
    }
    catch {
      // Storage may be unavailable. Still try to remove the other key.
    }
  }
}

function writeLocalCache(checksumKey: string, dumpKey: string, version: string, compressedDump: string) {
  try {
    const storage = window.localStorage
    storage.removeItem(checksumKey)
    storage.removeItem(dumpKey)
    storage.setItem(dumpKey, compressedDump)
    storage.setItem(checksumKey, version)
  }
  catch (error) {
    console.error('Failed to cache the collection database', error)
    clearLocalCache(checksumKey, dumpKey)
  }
}

async function parseDump(compressedDump: string) {
  const dump = await decompressSQLDump(compressedDump)
  if (!Array.isArray(dump) || !dump.every(command => typeof command === 'string')) {
    throw new TypeError('Expected a database dump containing an array of SQL statements')
  }
  return dump
}

function readCollectionChecksum(checksumId: string) {
  try {
    return db.exec({
      sql: `SELECT version, ready FROM ${tables.info} WHERE id = ?`,
      bind: [checksumId],
      rowMode: 'object',
      returnValue: 'resultRows',
    })[0]
  }
  catch {
    // The info table does not exist before the first import.
    return undefined
  }
}

function matchesExpectedDumpMetadata(checksumId: string, expectedVersion: string) {
  const loaded = readCollectionChecksum(checksumId)
  return loaded?.version === expectedVersion && Boolean(loaded.ready)
}

function resetCollectionTables(collectionKey: string, checksumId: string) {
  if (tables[collectionKey]) {
    db.exec(`DROP TABLE IF EXISTS ${tables[collectionKey]}`)
  }
  try {
    db.exec({ sql: `DELETE FROM ${tables.info} WHERE id = ?`, bind: [checksumId] })
  }
  catch {
    // The info table does not exist before the first import.
  }
}

async function importDump(collectionKey: string, checksumId: string, dump: string[]) {
  resetCollectionTables(collectionKey, checksumId)
  const yieldToMain = createYielder()
  let allSucceeded = true
  for (const command of dump) {
    await yieldToMain()
    try {
      db.exec(command)
    }
    catch (error) {
      allSucceeded = false
      console.error('Error executing command', error)
    }
  }
  return allSucceeded
}

async function loadCollectionDatabase(collectionKey: string) {
  if (hasPreviewToken()) return db

  const checksumId = `checksum_${collectionKey}`
  const expectedVersion = checksums[collectionKey]
  if (expectedVersion && matchesExpectedDumpMetadata(checksumId, expectedVersion)) return db

  const checksumKey = `content_${checksumId}`
  const dumpKey = `content_collection_${collectionKey}`
  const useLocalCache = !import.meta.dev && clientDatabaseCache
  if (useLocalCache) {
    const cached = readLocalCache(checksumKey, dumpKey, expectedVersion)
    if (expectedVersion && cached !== null) {
      try {
        const importedCleanly = await importDump(collectionKey, checksumId, await parseDump(cached))
        if (importedCleanly && matchesExpectedDumpMetadata(checksumId, expectedVersion)) return db
      }
      catch {
        // Discard the unusable dump and fetch a fresh copy.
      }
      console.warn(`Discarding invalid cached database dump for ${collectionKey}`)
      resetCollectionTables(collectionKey, checksumId)
      clearLocalCache(checksumKey, dumpKey)
    }
  }

  const compressedDump = await fetchDatabase(undefined, collectionKey)
  let dump: string[]
  try {
    dump = await parseDump(compressedDump)
  }
  catch (error) {
    if (useLocalCache) clearLocalCache(checksumKey, dumpKey)
    throw error
  }

  const importedCleanly = await importDump(collectionKey, checksumId, dump)
  if (useLocalCache && expectedVersion) {
    if (importedCleanly && matchesExpectedDumpMetadata(checksumId, expectedVersion)) {
      writeLocalCache(checksumKey, dumpKey, expectedVersion, compressedDump)
    }
    else {
      console.warn(`Skipping cache for ${collectionKey}: SQL import failed or dump metadata does not match version ${expectedVersion}`)
      clearLocalCache(checksumKey, dumpKey)
    }
  }
  return db
}
