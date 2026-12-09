import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { CacheDriver } from 'comark-content'

/** A shared cache only the servers can reach, as Vercel's Runtime Cache: it throws without `LIVE_CACHE_DIR`, which the build doesn't set. */
export function sharedDriver(): CacheDriver {
  const file = (key: string) => {
    const dir = process.env.LIVE_CACHE_DIR
    if (!dir) throw new Error('The shared cache is only reachable from a server.')
    mkdirSync(dir, { recursive: true })
    return join(dir, encodeURIComponent(key))
  }
  return {
    getItem: (key) => {
      const path = file(key)
      try {
        return readFileSync(path, 'utf8')
      }
      catch {
        return null
      }
    },
    setItem: (key, value) => writeFileSync(file(key), value),
    removeItem: key => rmSync(file(key), { force: true }),
    getKeys: base => readdirSync(join(file(''), '..')).map(decodeURIComponent).filter(key => key.startsWith(base)),
  }
}
