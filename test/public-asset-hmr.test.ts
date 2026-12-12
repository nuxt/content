import fs from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import type { FSWatcher } from 'chokidar'
import { expect, test, vi } from 'vitest'
import { defineCollection } from '../src/utils'
import { generateCollectionTableDefinition, resolveCollection } from '../src/utils/collection'
import { getLocalDatabase } from '../src/utils/database'
import { watchContents } from '../src/utils/dev'
import { initiateValidatorsContext } from '../src/utils/dependencies'
import type { Manifest } from '../src/types/manifest'

const ready = vi.hoisted(() => [] as Promise<unknown>[])

vi.mock('chokidar', async (importOriginal) => {
  const chokidar = await importOriginal<typeof import('chokidar')>()
  const watch: typeof chokidar.watch = (...args) => {
    const watcher = chokidar.watch(...args)
    ready.push(new Promise<FSWatcher>(resolve => watcher.once('ready', () => resolve(watcher))))
    return watcher
  }
  return { ...chokidar, watch, default: { ...chokidar.default, watch } }
})

vi.mock('@nuxt/kit', async importOriginal => ({
  ...await importOriginal<typeof import('@nuxt/kit')>(),
  updateTemplates: () => Promise.resolve(),
}))

test.each([
  { filename: 'guide.MD', rejectFirstFile: false },
  { filename: 'guide.md', rejectFirstFile: true },
])('refreshes public asset links in $filename (earlier parse failure: $rejectFirstFile)', async ({ filename, rejectFirstFile }) => {
  const rootDir = await fs.mkdtemp(join(tmpdir(), 'nuxt-content-public-asset-hmr-'))
  const contentDir = join(rootDir, 'content')
  const publicDir = join(rootDir, 'public')
  const lateDir = join(rootDir, 'late-assets')
  const markdownPath = join(contentDir, filename)
  const firstFile = 'first.md'
  let failFirstFile = false
  let rejectedParses = 0
  const assetPath = join(lateDir, 'new.txt')
  const closeHooks: Array<() => unknown> = []
  const nitroHooks: Array<(nitro: { options: { publicAssets: Array<{ dir: string, baseURL: string }> } }) => unknown> = []
  const nuxt = {
    options: {
      rootDir,
      buildDir: join(rootDir, '.nuxt'),
      nitro: { publicAssets: [{ dir: publicDir, baseURL: '/files/' }] },
    },
    async callHook(event: string, context?: { file: { id: string } }) {
      if (event === 'content:file:beforeParse' && failFirstFile && context?.file.id.endsWith('/' + firstFile)) {
        rejectedParses++
        throw new Error('test hook rejects the first Markdown file')
      }
    },
    hook: (event: string, callback: (...args: never[]) => unknown) => {
      if (event === 'close') closeHooks.push(callback)
      if (event === 'nitro:init') nitroHooks.push(callback as typeof nitroHooks[number])
    },
  } as never
  const database = { type: 'sqlite' as const, filename: join(rootDir, 'contents.sqlite') }
  const db = await getLocalDatabase(database)
  try {
    await initiateValidatorsContext()
    await fs.mkdir(contentDir)
    await fs.mkdir(publicDir)
    await fs.mkdir(lateDir)
    await fs.writeFile(markdownPath, '# Home\n')
    const collection = resolveCollection('content', defineCollection({ type: 'page', source: '**/*' }))!
    for (const stmt of generateCollectionTableDefinition(collection, { drop: true }).split('\n')) {
      await db.exec(stmt)
    }
    for (const source of collection.source!) {
      await source.prepare?.({ rootDir })
      const getKeys = source.getKeys!
      // Deliberately place the failing file before the one that should refresh.
      source.getKeys = async () => (await getKeys()).sort()
    }
    const manifest: Manifest = { collections: [collection], dump: { content: [] }, checksum: {}, checksumStructure: {}, components: [] }

    watchContents(nuxt, { _localDatabase: database } as never, manifest)
    await Promise.all(ready)
    await Promise.all(nitroHooks.map(callback => callback({
      options: {
        publicAssets: [{ dir: lateDir, baseURL: '/files/' }],
      },
    })))
    await Promise.all(ready)
    const sql = () => manifest.dump.content.find(query => query.includes(`'content/${filename}'`)) || ''
    if (rejectFirstFile) {
      await fs.writeFile(join(contentDir, firstFile), '# First\n\n[First guide](/files/new.txt)\n')
      await vi.waitFor(() => expect(manifest.dump.content.some(query => query.includes(`'content/${firstFile}'`))).toBe(true))
      failFirstFile = true
    }
    await fs.writeFile(markdownPath, '# Home\n\n[Read the guide](/files/new.txt)\n')
    await vi.waitFor(() => expect(sql()).toContain('/files/new.txt'))
    expect(sql()).not.toContain('"external":""')

    await fs.writeFile(assetPath, 'guide\n')
    await vi.waitFor(() => expect(sql()).toContain('"external":""'))
    expect(rejectedParses).toBe(rejectFirstFile ? 1 : 0)

    await fs.unlink(assetPath)
    await vi.waitFor(() => expect(sql()).not.toContain('"external":""'))
  }
  finally {
    await Promise.all(closeHooks.map(callback => callback()))
    db.close()
    await fs.rm(rootDir, { recursive: true, force: true })
  }
}, 20_000)
