import type { DatabaseAdapter } from '@nuxt/content'

export const HEARTBEAT_ID = 'heartbeat'
/** Heartbeat value of a prefix that is being pruned */
export const PRUNED = 'pruned'

export async function readHeartbeat(db: DatabaseAdapter, infoTable: string): Promise<string | undefined> {
  // Collection tables have no `structureVersion`, even if one of their rows has this id
  const row = await db.first<{ version: string }>(`SELECT version FROM ${infoTable} WHERE id = ? AND "structureVersion" = ''`, [HEARTBEAT_ID])
  return row?.version
}

/**
 * Refresh the heartbeat, unless another deployment is pruning this prefix.
 * @returns `false` when the prefix is being pruned
 */
export async function refreshHeartbeat(db: DatabaseAdapter, infoTable: string, now: number): Promise<boolean> {
  await db.exec(
    `INSERT INTO ${infoTable} ("id", "version", "structureVersion", "ready") VALUES (?, ?, '', true)`
    + ` ON CONFLICT ("id") DO UPDATE SET "version" = excluded."version" WHERE ${infoTable}."version" <> ?`,
    [HEARTBEAT_ID, String(now), PRUNED],
  )
  return await readHeartbeat(db, infoTable) !== PRUNED
}

export interface PruneOptions {
  /** Info table of the current deployment, never pruned */
  infoTable: string
  /** In milliseconds */
  maxAge: number
  now: number
  databaseType: string
  /** Maximum number of prefixes to prune in one run */
  limit?: number
}

/**
 * Drop the tables of the prefixes whose heartbeat is older than `maxAge`.
 * @returns the dropped tables
 */
export async function pruneUnusedPrefixes(db: DatabaseAdapter, { infoTable, maxAge, now, databaseType, limit = 5 }: PruneOptions): Promise<string[]> {
  const tables = await listTables(db, databaseType)
  const dropped: string[] = []
  let pruned = 0

  for (const candidate of tables) {
    if (pruned >= limit) {
      break
    }
    if (candidate === infoTable.toLowerCase() || !/^\w*info$/.test(candidate)) {
      continue
    }

    // Collection tables can end with `info` too, they have no heartbeat
    const heartbeat = await readHeartbeat(db, candidate).catch(() => undefined)
    if (!heartbeat || (heartbeat !== PRUNED && !(now - Number(heartbeat) > maxAge))) {
      continue
    }

    // Conditional, so a deployment that came back in the meantime keeps its tables
    await db.exec(`UPDATE ${candidate} SET "version" = ? WHERE id = ? AND "version" = ?`, [PRUNED, HEARTBEAT_ID, heartbeat])

    // Exact names only: `_preview_feat_` is also the start of `_preview_feat_x_`
    const prefix = candidate.slice(0, -'info'.length)
    const rows = await db.all<{ id: string }>(`SELECT id FROM ${candidate} WHERE id <> ?`, [HEARTBEAT_ID])
    const collectionTables = rows
      .map(row => prefix + row.id.replace(/^checksum_/, '').toLowerCase())
      .filter(table => tables.has(table))

    pruned++
    // Info table last, so the next run can resume this one if it stops halfway
    for (const table of [...collectionTables, candidate]) {
      // The owner drops its info table to take its tables back
      if (await readHeartbeat(db, candidate).catch(() => undefined) !== PRUNED) {
        break
      }
      await db.exec(`DROP TABLE IF EXISTS ${table}`)
      dropped.push(table)
    }
  }

  return dropped
}

/** Lowercased: Postgres folds unquoted table names, SQLite ignores their case */
export async function listTables(db: DatabaseAdapter, databaseType: string): Promise<Set<string>> {
  const rows = ['postgres', 'postgresql', 'pglite'].includes(databaseType)
    ? await db.all<{ name: string }>('SELECT table_name AS name FROM information_schema.tables WHERE table_schema = current_schema()')
    : await db.all<{ name: string }>('SELECT name FROM sqlite_master WHERE type = \'table\'')
  return new Set(rows.map(row => row.name.toLowerCase()))
}
