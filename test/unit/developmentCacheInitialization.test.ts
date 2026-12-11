// @vitest-environment node
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, test, vi } from 'vitest'
import nodeSqlite from 'db0/connectors/node-sqlite'
import { getLocalDatabase } from '../../src/utils/database'

const cleanup: Array<() => Promise<void>> = []
afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) {
    await close()
  }
})

async function createCache() {
  const directory = await mkdtemp(join(tmpdir(), 'content-cache-init-'))
  cleanup.push(() => rm(directory, { recursive: true, force: true }))
  const config = { type: 'sqlite', filename: join(directory, 'cache.sqlite') } as const
  const connector = nodeSqlite({ path: config.filename })
  cleanup.push(async () => {
    await connector.dispose?.()
  })
  return { config, connector }
}

test('concurrent cache opens wait for initialization and share the connection', async () => {
  const { config, connector } = await createCache()
  const exec = connector.exec.bind(connector)
  let release!: () => void
  let started!: () => void
  const wait = new Promise<void>((resolve) => {
    release = resolve
  })
  const initialization = new Promise<void>((resolve) => {
    started = resolve
  })
  let first = true
  vi.spyOn(connector, 'exec').mockImplementation(async (sql) => {
    if (first) {
      first = false
      started()
      await wait
    }
    await exec(sql)
  })

  const opening = getLocalDatabase(config, { connector })
  await initialization
  const reading = getLocalDatabase(config, { connector })
    .then(db => db.fetchDevelopmentCacheForKey('__DATABASE_VERSION__'))
  // Attach a handler before unblocking to capture failures in the early reader.
  void reading.catch(() => {})
  try {
    await new Promise(resolve => setImmediate(resolve))
    release()
    await expect(reading).resolves.toBeDefined()
  }
  finally {
    release()
    const db = await opening
    db.close()
  }
})

test('a failed cache initialization can be retried', async () => {
  const { config, connector } = await createCache()
  const error = new Error('initial cache creation failed')
  vi.spyOn(connector, 'exec').mockRejectedValueOnce(error)
  await expect(getLocalDatabase(config, { connector })).rejects.toBe(error)

  const replacement = nodeSqlite({ path: config.filename })
  cleanup.push(async () => {
    await replacement.dispose?.()
  })
  const db = await getLocalDatabase(config, { connector: replacement })
  try {
    expect(db.database).toBe(replacement)
    await expect(db.fetchDevelopmentCacheForKey('__DATABASE_VERSION__')).resolves.toBeDefined()
  }
  finally {
    db.close()
  }
})
