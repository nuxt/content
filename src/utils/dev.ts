import { createUnplugin } from 'unplugin'
import type { ViteDevServer } from 'vite'
import crypto from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { join, resolve } from 'pathe'
import type { Nuxt } from '@nuxt/schema'
import { isIgnored, updateTemplates, useLogger } from '@nuxt/kit'
import type { NuxtLogger } from '@nuxt/kit'
import chokidar from 'chokidar'
import micromatch from 'micromatch'
import { withTrailingSlash } from 'ufo'
import type { ModuleOptions, ResolvedCollection } from '../types'
import type { Manifest } from '../types/manifest'
import { getLocalDatabase } from './database'
import { generateCollectionInsert } from './collection'
import { createParser } from './content'
import { getPublicAssetDirectories, getPublicAssetLinks } from './content/public-assets'
import { moduleTemplates } from './templates'
import { getExcludedSourcePaths, parseSourceBase } from './source'
import { createHooks } from 'hookable'

export const logger: NuxtLogger = useLogger('@nuxt/content')

export const contentHooks = createHooks<{
  'hmr:content:update': (data: { key: string, collection: string, queries: string[] }) => void
}>()

interface HMRPluginOptions {
  nuxt: Nuxt
  moduleOptions: ModuleOptions
  manifest: Manifest
}

export const NuxtContentHMRUnplugin = createUnplugin((opts: HMRPluginOptions) => {
  const { nuxt, moduleOptions, manifest } = opts
  const componentsTemplatePath = join(nuxt.options.buildDir, 'content/components.ts')

  watchContents(nuxt, moduleOptions, manifest)
  watchComponents(nuxt)

  return {
    name: 'nuxt-content-hmr-unplugin',
    vite: {
      configureServer(server: ViteDevServer) {
        server.watcher.on('change', (file) => {
          if (file === componentsTemplatePath) {
            return server.ws.send({ type: 'full-reload' })
          }
        })

        contentHooks.hook('hmr:content:update', (data) => {
          server.ws.send({
            type: 'custom',
            event: 'nuxt-content:update',
            data,
          })
        })
      },
    },
  }
})

export function watchContents(nuxt: Nuxt, options: ModuleOptions, manifest: Manifest) {
  const collectionParsers: Record<string, { checksum: string, parser: Awaited<ReturnType<typeof createParser>> }> = {}
  let directories = getPublicAssetDirectories(nuxt)
  let publicAssetLinks = getPublicAssetLinks(nuxt, directories)

  const collections = manifest.collections
  let db: Awaited<ReturnType<typeof getLocalDatabase>>
  async function getDb() {
    if (!db) {
      db = await getLocalDatabase(options._localDatabase!, { nativeSqlite: options.experimental?.nativeSqlite })
    }
    return db
  }

  const sourceMap = collections.flatMap((c) => {
    if (c.source) {
      return c.source.filter(s => !s.repository).map((s) => {
        const { fixed } = parseSourceBase(s)
        return { collection: c, source: s, cwd: s.cwd && withTrailingSlash(s.cwd), prefix: s.cwd && withTrailingSlash(join(s.cwd, fixed)) }
      })
    }
    return []
  }).filter(({ source }) => source.cwd)

  const dirsToWatch = Array.from(new Set(sourceMap.map(({ prefix }) => prefix)))
    // Filter out empty cwd for custom collections
    .filter(Boolean)

  const watcher = chokidar.watch(dirsToWatch, {
    ignoreInitial: true,
    ignored: (path) => {
      const match = sourceMap.find(({ source, cwd, prefix }) => {
        if (withTrailingSlash(path) === prefix) return true
        if (prefix && path.startsWith(prefix)) {
          return micromatch.isMatch(
            path.substring(cwd.length),
            '**',
            { ignore: getExcludedSourcePaths(source), dot: true },
          )
        }

        return false
      })

      return !match
    },
  })

  // Serialize content writes and asset-triggered reparses to keep the dump and cache in sync.
  let pending = Promise.resolve()
  function enqueue(task: () => Promise<void>) {
    pending = pending.then(task).catch(error => logger.warn(error))
  }

  watcher.on('add', path => enqueue(() => onChange(path)))
  watcher.on('change', path => enqueue(() => onChange(path)))
  watcher.on('unlink', path => enqueue(() => onRemove(path)))

  const buildDir = withTrailingSlash(resolve(nuxt.options.buildDir))
  const sourceAssetDirs = () => [...new Set(directories.map(({ dir }) => dir))]
    .filter(dir => !withTrailingSlash(dir).startsWith(buildDir))
  let assetRefreshTimer: ReturnType<typeof setTimeout> | undefined
  const scheduleAssetRefresh = () => {
    clearTimeout(assetRefreshTimer)
    assetRefreshTimer = setTimeout(() => enqueue(refreshPublicAssets), 50)
  }
  function watchAssetDirs(roots: string[]) {
    return chokidar.watch(roots, { ignoreInitial: true, followSymlinks: false })
      // Catch changes between the initial inventory and watcher setup.
      .on('ready', scheduleAssetRefresh)
      .on('add', scheduleAssetRefresh)
      .on('unlink', scheduleAssetRefresh)
  }
  let watchedAssetDirs = sourceAssetDirs()
  let assetWatcher = watchAssetDirs(watchedAssetDirs)

  nuxt.hook('nitro:init', async (nitro) => {
    directories = getPublicAssetDirectories(nuxt, nitro.options.publicAssets)
    publicAssetLinks = getPublicAssetLinks(nuxt, directories)
    const roots = sourceAssetDirs()
    if (roots.length !== watchedAssetDirs.length || roots.some(dir => !watchedAssetDirs.includes(dir))) {
      const previousWatcher = assetWatcher
      watchedAssetDirs = roots
      assetWatcher = watchAssetDirs(roots)
      previousWatcher.removeAllListeners()
      await previousWatcher.close()
    }
  })

  async function refreshPublicAssets() {
    const scannedDirectories = directories
    const previous = await publicAssetLinks
    const current = await getPublicAssetLinks(nuxt, scannedDirectories)
    if (scannedDirectories !== directories) return
    publicAssetLinks = Promise.resolve(current)
    if (previous.checksum === current.checksum) return

    // An unchanged Markdown file can gain or lose an external link as assets change.
    // Remote or virtual content sources are not part of the development file watcher.
    const files = await Promise.all(sourceMap.map(async ({ source, prefix }) => {
      if (!prefix) return []
      const keys = await source.getKeys?.() || []
      return keys.filter(key => /\.md$/i.test(key)).map(key => join(prefix, key))
    }))
    for (const file of new Set(files.flat())) {
      try {
        await onChange(file)
      }
      catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') logger.warn(error)
      }
    }
  }

  async function onChange(pathOrError: string | Error) {
    if (pathOrError instanceof Error) {
      return
    }
    // resolve path using `pathe.resolve` to use `/` instead of `\` on windows, otherwise `micromatch` will not match
    const absolutePath = resolve(pathOrError as string)
    const matches = sourceMap.filter(({ source, cwd }) => {
      if (cwd && absolutePath.startsWith(cwd)) {
        return micromatch.isMatch(absolutePath.substring(cwd.length), source!.include, { ignore: getExcludedSourcePaths(source), dot: true })
      }

      return false
    })
    if (matches.length) {
      const db = await getDb()

      let content: string | undefined
      for (const match of matches) {
        const { collection, source, cwd } = match
        const path = absolutePath.substring(cwd.length)
        logger.info(`File \`${path}\` changed on \`${collection.name}\` collection`)
        const { fixed } = parseSourceBase(source)

        const filePath = path.substring(fixed.length)
        const keyInCollection = join(collection.name, source?.prefix || '', filePath)
        const fullPath = join(cwd, path)

        if (content === undefined) {
          content = await readFile(fullPath, 'utf8')
          if (content === '') {
            // If users edit the file very quickly, in some race-condition, the file content might be read as empty.
            // To deal with this scenario, we wait for 50ms if the file is empty and try again.
            content = await new Promise<string>(resolve => setTimeout(resolve, 50))
              .then(() => readFile(fullPath, 'utf8'))
          }
        }

        const assets = await publicAssetLinks
        const checksum = getContentChecksum(assets.checksum + content!)
        const localCache = await db.fetchDevelopmentCacheForKey(keyInCollection)

        let parsedContent = localCache?.value || ''

        // If the local cache is not present or the checksum does not match, we need to parse the content
        if (!localCache || localCache?.checksum !== checksum) {
          if (collectionParsers[collection.name]?.checksum !== assets.checksum) {
            collectionParsers[collection.name] = { checksum: assets.checksum, parser: await createParser(collection, nuxt, assets) }
          }
          const parser = collectionParsers[collection.name]!.parser
          parsedContent = await parser({
            id: keyInCollection,
            body: content!,
            path: fullPath,
            collectionType: collection.type,
          }).then(result => JSON.stringify(result))

          await db.insertDevelopmentCache(keyInCollection, parsedContent, checksum)
        }

        const insert = generateCollectionInsert(collection, JSON.parse(parsedContent))
        await broadcast(collection, keyInCollection, insert)
      }
    }
  }

  async function onRemove(pathOrError: string | Error) {
    if (pathOrError instanceof Error) {
      return
    }
    // resolve path using `pathe.resolve` to use `/` instead of `\` on windows, otherwise `micromatch` will not match
    const absolutePath = resolve(pathOrError as string)
    const matches = sourceMap.filter(({ source, cwd }) => {
      if (cwd && absolutePath.startsWith(cwd)) {
        return micromatch.isMatch(absolutePath.substring(cwd.length), source!.include, { ignore: getExcludedSourcePaths(source), dot: true })
      }

      return false
    })
    if (matches.length) {
      const db = await getDb()
      for (const match of matches) {
        const { collection, source, cwd } = match
        const path = absolutePath.substring(cwd.length)
        logger.info(`File \`${path}\` removed from \`${collection.name}\` collection`)
        const { fixed } = parseSourceBase(source)

        const filePath = path.substring(fixed.length)
        const keyInCollection = join(collection.name, source?.prefix || '', filePath)

        await db.deleteDevelopmentCache(keyInCollection)

        await broadcast(collection, keyInCollection)
      }
    }
  }

  async function broadcast(collection: ResolvedCollection, key: string, insert?: ReturnType<typeof generateCollectionInsert>) {
    const db = await getDb()
    const removeQuery = `DELETE FROM ${collection.tableName} WHERE id = '${key.replace(/'/g, '\'\'')}';`
    await db.exec(removeQuery)
    if (insert) {
      await Promise.all(insert.queries.map(query => db.exec(query)))
    }

    const collectionDump = manifest.dump[collection.name]!
    const keyIndex = collectionDump.findIndex(item => item.includes(`'${key}'`))
    const indexToUpdate = keyIndex !== -1 ? keyIndex : collectionDump.length
    const itemsToRemove = keyIndex === -1 ? 0 : 1

    if (insert) {
      const dumpQueries = insert.queries.map(query => `${query} -- ${insert.hash}`)
      collectionDump.splice(indexToUpdate, itemsToRemove, ...dumpQueries)
    }
    else {
      collectionDump.splice(indexToUpdate, itemsToRemove)
    }

    await updateTemplates({
      filter: template => [
        moduleTemplates.manifest,
        moduleTemplates.fullCompressedDump,
        // moduleTemplates.raw,
      ].includes(template.filename),
    })

    contentHooks.callHook('hmr:content:update', {
      key,
      collection: collection.name,
      queries: insert ? [removeQuery, ...insert.queries] : [removeQuery],
    })
  }

  nuxt.hook('close', async () => {
    clearTimeout(assetRefreshTimer)
    watcher.removeAllListeners()
    assetWatcher.removeAllListeners()
    await Promise.all([watcher.close(), assetWatcher.close()])
    await pending
    db?.close()
  })
}

export function watchComponents(nuxt: Nuxt) {
  const contentDir = join(nuxt.options.rootDir, 'content')
  const componentsTemplatePath = join(nuxt.options.buildDir, 'content/components.ts')
  nuxt.options.vite.server ||= {}
  nuxt.options.vite.server.watch ||= {}
  nuxt.options.vite.server.watch.ignored = (file) => {
    if (file.startsWith(contentDir)) {
      return true
    }
    return file !== componentsTemplatePath && isIgnored(file)
  }

  let componentDirs: string[] = []
  nuxt.hook('components:dirs', (allDirs) => {
    componentDirs = allDirs.map(dir => typeof dir === 'string' ? dir : dir.path).filter(Boolean)
  })

  nuxt.hook('builder:watch', async (event, relativePath) => {
    if (!['add', 'unlink'].includes(event)) {
      return
    }
    const path = resolve(nuxt.options.srcDir, relativePath)
    if (componentDirs.some(dir => path.startsWith(dir + '/'))) {
      await updateTemplates({
        filter: template => [moduleTemplates.components].includes(template.filename),
      })
    }
  })
}

export function getContentChecksum(content: string) {
  return crypto
    .createHash('md5')
    .update(content, 'utf8')
    .digest('hex')
}

export function* chunks<T>(arr: T[], size: number): Generator<T[], void, unknown> {
  for (let i = 0; i < arr.length; i += size) {
    yield arr.slice(i, i + size)
  }
}
