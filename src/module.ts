import { stat, readFile } from 'node:fs/promises'
import zlib from 'node:zlib'
import { promisify } from 'node:util'
import {
  defineNuxtModule,
  createResolver,
  addTemplate,
  addTypeTemplate,
  addImports,
  addServerImports,
  addPlugin,
  hasNuxtModule,
  updateTemplates,
  addComponent,
  installModule,
  addVitePlugin,
  resolveServerVariant,
} from '@nuxt/kit'
import type { Nuxt } from '@nuxt/schema'
import type { ModuleOptions as MDCModuleOptions } from '@nuxtjs/mdc'
import { hash } from 'ohash'
import { join } from 'pathe'
import htmlTags from '@nuxtjs/mdc/runtime/parser/utils/html-tags-list'
import { kebabCase, pascalCase } from 'scule'
import defu from 'defu'
import { version } from '../package.json'
import { generateCollectionInsert, generateCollectionTableDefinition } from './utils/collection'
import { componentsManifestTemplate, contentTypesTemplate, fullDatabaseRawDumpTemplate, manifestTemplate, moduleTemplates } from './utils/templates'
import type { ResolvedCollection } from './types/collection'
import type { ModuleOptions } from './types/module'
import { getContentChecksum, logger, chunks, NuxtContentHMRUnplugin } from './utils/dev'
import { loadContentConfig } from './utils/config'
import { createParser } from './utils/content'
import { configureMDCModule } from './utils/mdc'
import { findPreset } from './presets'
import type { Manifest } from './types/manifest'
import { setupPreview, setupPreviewWithAPI, shouldEnablePreview } from './utils/preview/module'
import { parseSourceBase } from './utils/source'
import { databaseVersion, getLocalDatabase, refineDatabaseConfig, resolveDatabaseAdapter } from './utils/database'
import type { CacheEntry, ParsedContentFile } from './types'
import { initiateValidatorsContext } from './utils/dependencies'

// Export public utils
export * from './utils'
export type * from './types'

const moduleDefaults: Partial<ModuleOptions> = {
  _localDatabase: {
    type: 'sqlite',
    filename: '.data/content/contents.sqlite',
  },
  preview: {},
  watch: { enabled: true },
  llms: true,
  renderer: {
    alias: {},
    anchorLinks: {
      h2: true,
      h3: true,
      h4: true,
    },
  },
  build: {
    pathMeta: {},
    markdown: {},
    yaml: {},
    csv: {
      delimiter: ',',
      json: true,
    },
  },
  experimental: {
    nativeSqlite: false,
  },
}

export default defineNuxtModule<ModuleOptions>({
  meta: {
    name: '@nuxt/content',
    configKey: 'content',
    version,
    compatibility: {
      nuxt: '>=4.1.0 || ^3.19.0',
    },
    docs: 'https://content.nuxt.com',
  },
  defaults: moduleDefaults,
  moduleDependencies(nuxt) {
    const nuxtOptions = nuxt.options as unknown as { content: ModuleOptions }
    const contentOptions = defu(nuxtOptions.content, moduleDefaults)

    return {
      '@nuxtjs/mdc': {
        overrides: {
          highlight: contentOptions.build?.markdown?.highlight,
          components: {
            prose: true,
            map: contentOptions.renderer.alias,
          },
          headings: {
            anchorLinks: contentOptions.renderer.anchorLinks,
          },
          remarkPlugins: contentOptions.build?.markdown?.remarkPlugins,
          rehypePlugins: contentOptions.build?.markdown?.rehypePlugins,
        },
        defaults: {
          highlight: { noApiRoute: true },
        },
      },
    }
  },
  async setup(options, nuxt) {
    const resolver = createResolver(import.meta.url)
    const manifest: Manifest = {
      checksumStructure: {},
      checksum: {},
      dump: {},
      components: [],
      collections: [],
    }

    // Detect installed validators and them into content context
    await initiateValidatorsContext()

    const { collections } = await loadContentConfig(nuxt, options)
    manifest.collections = collections

    nuxt.options.vite.optimizeDeps = defu(nuxt.options.vite.optimizeDeps, {
      exclude: ['@sqlite.org/sqlite-wasm'],
    })

    // Ignore content directory files in building
    nuxt.options.ignore = [...(nuxt.options.ignore || []), 'content/**']

    // Helpers are designed to be enviroment agnostic
    addImports([
      { name: 'queryCollection', from: resolver.resolve('./runtime/client') },
      { name: 'queryCollectionSearchSections', from: resolver.resolve('./runtime/client') },
      { name: 'queryCollectionNavigation', from: resolver.resolve('./runtime/client') },
      { name: 'queryCollectionItemSurroundings', from: resolver.resolve('./runtime/client') },
      { name: 'useSearchCollection', from: resolver.resolve('./runtime/client') },
    ])
    addServerImports([
      { name: 'queryCollection', from: resolver.resolve('./runtime/nitro') },
      { name: 'queryCollectionSearchSections', from: resolver.resolve('./runtime/nitro') },
      { name: 'queryCollectionNavigation', from: resolver.resolve('./runtime/nitro') },
      { name: 'queryCollectionItemSurroundings', from: resolver.resolve('./runtime/nitro') },
    ])
    addComponent({ name: 'ContentRenderer', filePath: resolver.resolve('./runtime/components/ContentRenderer.vue') })

    // Add Templates & aliases
    addTemplate(fullDatabaseRawDumpTemplate(manifest))
    nuxt.options.alias = defu(nuxt.options.alias, {
      '#content/components': addTemplate(componentsManifestTemplate(manifest)).dst,
      '#content/manifest': addTemplate(manifestTemplate(manifest)).dst,
    })

    // Add content types to Nuxt and Nitro
    const typesTemplateDst = addTypeTemplate(contentTypesTemplate(manifest.collections)).dst
    nuxt.options.nitro.typescript = defu(nuxt.options.nitro.typescript, {
      tsConfig: {
        include: [typesTemplateDst],
      },
    })

    // Register user components
    const _layers = [...nuxt.options._layers].reverse()
    for (const layer of _layers) {
      const path = resolver.resolve(layer.config.srcDir, 'components/content')
      const dirStat = await stat(path).catch((): null => null)
      if (dirStat && dirStat.isDirectory()) {
        nuxt.hook('components:dirs', (dirs) => {
          dirs.unshift({ path, pathPrefix: false, prefix: '' })
        })
      }
    }

    // Prerender public collection dumps by default so browsers can fetch them.
    nuxt.options.routeRules ||= {}

    nuxt.options.routeRules![`/__nuxt_content/**`] = {
      ...nuxt.options.routeRules![`/__nuxt_content/**`],
      // @ts-expect-error - Prevent nuxtseo from indexing nuxt-content routes
      robots: false,
      cache: false,
    }

    manifest.collections.forEach((collection) => {
      if (!collection.private) {
        const key = `/__nuxt_content/${collection.name}/sql_dump.txt`
        nuxt.options.routeRules![key] = defu(nuxt.options.routeRules![key], { prerender: true })
      }
    })

    // Kit picks the `nuxt/server` files on a Nitro 3 host, and the `.legacy` ones written for Nitro 2 otherwise
    const queryHandler = resolveServerVariant({
      nuxt: resolver.resolve('./runtime/api/query.post'),
      nitro2: resolver.resolve('./runtime/api/query.post.legacy'),
    })
    const serverFetch = resolveServerVariant({
      nuxt: resolver.resolve('./runtime/internal/server-fetch'),
      nitro2: resolver.resolve('./runtime/internal/server-fetch.legacy'),
    })

    nuxt.hook('nitro:config', async (config) => {
      const preset = findPreset(nuxt)
      await preset.setupNitro(config, { manifest, resolver, moduleOptions: options, nuxt })

      const sqliteConnector = options.experimental?.sqliteConnector || (options.experimental?.nativeSqlite ? 'native' : undefined)
      const resolveOptions = { resolver, sqliteConnector }
      config.alias ||= {}
      config.alias['#content/adapter'] = await resolveDatabaseAdapter(config.runtimeConfig!.content!.database?.type || options.database.type, resolveOptions)
      // Build-time local adapter must use a connector compatible with the build environment.
      // When targeting Bun but building on Node.js, fall back to a Node.js-compatible connector.
      const localSqliteConnector = (sqliteConnector === 'bun' && !process.versions.bun) ? undefined : sqliteConnector
      config.alias['#content/local-adapter'] = await resolveDatabaseAdapter(options._localDatabase!.type || 'sqlite', { resolver, sqliteConnector: localSqliteConnector })
      if (serverFetch) {
        config.alias['#content/server-fetch'] = serverFetch
      }

      config.handlers ||= []
      if (queryHandler) {
        manifest.collections.forEach((collection) => {
          config.handlers!.push({
            route: `/__nuxt_content/${collection.name}/query`,
            handler: queryHandler,
          })
        })
      }

      // Handle HMR changes
      if (nuxt.options.dev && options.watch?.enabled !== false) {
        addPlugin({ src: resolver.resolve('./runtime/plugins/websocket.dev'), mode: 'client' })
        addVitePlugin(NuxtContentHMRUnplugin.vite({
          nuxt,
          moduleOptions: options,
          manifest,
        }))
      }
    })

    // Installed at `modules:done` so a module listed after this one can set `content.llms = false`
    nuxt.hook('modules:done', async () => {
      const llms = (nuxt.options as unknown as { content?: ModuleOptions }).content?.llms ?? options.llms
      if (llms !== false && hasNuxtModule('nuxt-llms')) {
        await installModule(resolver.resolve('./features/llms'))
      }
    })

    await configureMDCModule(options, nuxt)

    nuxt.hook('modules:done', async () => {
      const preset = findPreset(nuxt)
      await preset?.setup?.(options, nuxt, { resolver, manifest })
      // Provide default database configuration here since nuxt is merging defaults and user options
      options.database ||= { type: 'sqlite', filename: './contents.sqlite' }
      await refineDatabaseConfig(options._localDatabase, { rootDir: nuxt.options.rootDir, updateSqliteFileName: true })
      await refineDatabaseConfig(options.database, { rootDir: nuxt.options.rootDir })

      // Module Options
      nuxt.options.runtimeConfig.public.content = {
        wsUrl: '',
      }
      nuxt.options.runtimeConfig.content = {
        databaseVersion,
        version,
        database: options.database,
        localDatabase: options._localDatabase!,
        integrityCheck: true,
      } as never
    })

    if (nuxt.options._prepare) {
      return
    }

    // Generate collections and sql dump to update templates local database
    // `modules:done` is triggered for all environments
    nuxt.hook('modules:done', async () => {
      const fest = await processCollectionItems(nuxt, manifest.collections, options)
      // Update manifest
      manifest.checksumStructure = fest.checksumStructure
      manifest.checksum = fest.checksum
      manifest.dump = fest.dump
      manifest.components = fest.components

      await updateTemplates({
        filter: template => [
          moduleTemplates.fullRawDump,
          moduleTemplates.fullCompressedDump,
          moduleTemplates.manifest,
          moduleTemplates.components,
        ].includes(template.filename),
      })

      // Handle preview mode
      if (hasNuxtModule('nuxt-studio')) {
        await setupPreview(options, nuxt, resolver, manifest)
      }
      if (shouldEnablePreview(nuxt, options)) {
        await setupPreviewWithAPI(options, nuxt, resolver, manifest)
      }
    })

    nuxt.hook('nitro:build:public-assets', async () => {
      try {
        const fest = await processCollectionItems(nuxt, manifest.collections, options)
        // validate content
        for (const collection of manifest.collections) {
          if (!collection.private) {
            // load the compressed dump
            const route = `/__nuxt_content/${collection.name}/sql_dump`
            const outputPath = `.output/public${route}`
            try {
              const stats = await stat(outputPath)
              let path = outputPath
              if (stats.isDirectory()) {
                path = join(outputPath, 'index.html')
              }
              // decompress content and validate
              await validateContent(path, fest.dump[collection.name])
            }
            catch (error) {
              console.error(`Failed to read file ${outputPath}: ${error}`)
              throw error
            }
          }
        }
      }
      catch (error) {
        logger.error('Build process terminated due to validation failure:', error)
        process.exit(1)
      }
    })
  },
})

const gunzip = promisify(zlib.gunzip)
// decompress content
async function decompressContent(content: string): Promise<string> {
  const buffer = Buffer.from(content, 'base64')
  const decompressed = await gunzip(buffer)
  return decompressed.toString('utf-8')
}

// validate content is same as the original
async function validateContent(dumpPath: string, dump: Array<string>) {
  try {
    // read the compressed content
    const compressedContent = await readFile(dumpPath, 'utf-8')

    // decompress the content
    const decompressedContent = await decompressContent(compressedContent)

    // join the dump array into a single string
    const dumpSQLContent = dump.join('\n')
    if (dumpSQLContent === decompressedContent) {
      logger.success(`Content of ${dumpPath} checks out OK`)
    }
    else {
      logger.error(`Content of ${dumpPath} does not match`)
      throw new Error(`Validation failed for ${dumpPath}: Content does not match`)
    }
  }
  catch (error: unknown) {
    if (error instanceof Error) {
      logger.error(`Error validating content of ${dumpPath}:`, error.message, 'please check your config or server/middleware')
      throw error
    }
    else {
      logger.error(`Error validating content of ${dumpPath}:`, error)
      throw new Error(`Unknown error occurred during validation of ${dumpPath}`)
    }
  }
}

async function processCollectionItems(nuxt: Nuxt, collections: ResolvedCollection[], options: ModuleOptions) {
  const collectionDump: Record<string, string[]> = {}
  const collectionChecksum: Record<string, string> = {}
  const collectionChecksumStructure: Record<string, string> = {}
  const requestedConnector = options.experimental?.sqliteConnector || (options.experimental?.nativeSqlite ? 'native' : undefined)
  const buildConnector = (requestedConnector === 'bun' && !process.versions.bun) ? undefined : requestedConnector
  const db = await getLocalDatabase(options._localDatabase, {
    sqliteConnector: buildConnector,
  })
  const databaseContents = await db.fetchDevelopmentCache()

  const configHash = hash({
    mdcHighlight: (nuxt.options as unknown as { mdc: MDCModuleOptions }).mdc?.highlight,
    contentBuild: options.build?.markdown,
  })

  const infoCollection = collections.find(c => c.name === 'info')!

  const startTime = performance.now()
  let filesCount = 0
  let cachedFilesCount = 0
  let parsedFilesCount = 0

  // Store components used in the content provided by
  // custom parsers using the `__metadata.components` field.
  // This will allow to correctly generate production imports
  const usedComponents: Array<string> = []

  // Remove all existing content collections to start with a clean state
  db.dropContentTables()
  // Create database dump
  for await (const collection of collections) {
    if (collection.name === 'info') {
      continue
    }
    const collectionHash = hash(collection)
    const collectionQueries = generateCollectionTableDefinition(collection, { drop: true })
      .split('\n').map(q => `${q} -- structure`)

    if (!collection.source) {
      continue
    }

    const parse = await createParser(collection, nuxt)

    const structureVersion = collectionChecksumStructure[collection.name] = hash(collectionQueries)

    for await (const source of collection.source) {
      if (source.prepare) {
        // @ts-expect-error - `__rootDir` is a private property to store the layer's cwd
        const rootDir = (source.repository ? options._remoteSourceRootDir : collection.__rootDir)
          || nuxt.options.rootDir
        await source.prepare({ rootDir })
      }

      const { fixed } = parseSourceBase(source)
      const cwd = source.cwd
      const _keys = await source.getKeys?.() || []

      filesCount += _keys.length

      /**
       * list is an array of tuples
       * 0: filePath/key
       * 1: queries
       * 2: hash
       */
      const list: Array<[string, Array<string>, string]> = []
      for await (const chunk of chunks(_keys, 25)) {
        const cacheEntries: CacheEntry[] = []
        await Promise.all(chunk.map(async (key) => {
          const keyInCollection = join(collection.name, source?.prefix || '', key)
          const fullPath = join(cwd, fixed, key)
          const cache = databaseContents[keyInCollection]

          try {
            const content = await source.getItem?.(key) || ''
            const checksum = getContentChecksum(configHash + collectionHash + content)

            let parsedContent: ParsedContentFile
            if (cache && cache.checksum === checksum) {
              cachedFilesCount += 1
              parsedContent = JSON.parse(cache.value)
            }
            else {
              parsedFilesCount += 1
              parsedContent = await parse({
                id: keyInCollection,
                body: content,
                path: fullPath,
                collectionType: collection.type,
              })
              if (parsedContent) {
                const value = JSON.stringify(parsedContent)
                cacheEntries.push({ id: keyInCollection, value, checksum })
              }
            }

            // Add manually provided components from the content
            if (parsedContent?.__metadata?.components) {
              usedComponents.push(...parsedContent.__metadata.components)
            }

            const { queries, hash } = generateCollectionInsert(collection, parsedContent)
            list.push([key, queries, hash])
          }
          catch (e: unknown) {
            logger.warn(`"${keyInCollection}" is ignored because parsing is failed. Error: ${e instanceof Error ? e.message : 'Unknown error'}`)
          }
        }))
        await db.insertDevelopmentCacheBatch(cacheEntries)
      }

      // Sort by file name to ensure consistent order
      list.sort((a, b) => String(a[0]).localeCompare(String(b[0])))

      collectionQueries.push(...list.flatMap(([, sql, hash]) => sql.map(q => `${q} -- ${hash}`)))
    }

    const version = collectionChecksum[collection.name] = `${databaseVersion}--${hash(collectionQueries)}`

    collectionDump[collection.name] = [
      // we have to start the series of queries
      // by telling everyone that we are setting up the collection so no
      // other request start doing the same work and fail
      // so we create a new entry in the info table saying that it is not ready yet
      // NOTE: all queries having the structure comment at the end, will be ignored at init if no
      // structure changes are detected in the structureVersion
      `${generateCollectionTableDefinition(infoCollection, { drop: false })} -- structure`,
      ...generateCollectionInsert(infoCollection, { id: `checksum_${collection.name}`, version, structureVersion, ready: false }).queries.map(row => `${row} -- meta`),

      // Insert queries for the collection
      ...collectionQueries,

      // and finally when we are finished, we update the info table to say that the init is done
      `UPDATE ${infoCollection.tableName} SET ready = true WHERE id = 'checksum_${collection.name}'; -- meta`,
    ]
  }

  const sqlDumpList = Object.values(collectionDump).flatMap(a => a)

  // Drop info table and recreate it
  db.exec(`DROP TABLE IF EXISTS ${infoCollection.tableName}`)
  // Use transaction for faster execution (SQLite only)
  try {
    if (db.supportsTransactions) {
      db.exec('BEGIN TRANSACTION')
    }
    for (const sql of sqlDumpList) {
      db.exec(sql)
    }
    if (db.supportsTransactions) {
      db.exec('COMMIT')
    }
  }
  catch (error) {
    if (db.supportsTransactions) {
      try {
        db.exec('ROLLBACK')
      }
      catch {
        // Ignore rollback errors, original error takes precedence
      }
    }
    throw error
  }

  const tags = sqlDumpList.flatMap((sql: string): RegExpMatchArray | [] => sql.match(/(?<=(^|,|\[)\[")[^"]+(?=")/g) || [])
  const uniqueTags = [
    ...Object.values(options.renderer.alias || {}),
    ...new Set(tags),
    ...new Set(usedComponents),
  ]
    .map(tag => getMappedTag(tag, options?.renderer?.alias))
    .filter(tag => !htmlTags.has(kebabCase(tag)))
    .map(tag => pascalCase(tag))

  const endTime = performance.now()
  logger.success(`Processed ${collections.length} collections and ${filesCount} files in ${(endTime - startTime).toFixed(2)}ms (${cachedFilesCount} cached, ${parsedFilesCount} parsed)`)

  return {
    checksumStructure: collectionChecksumStructure,
    checksum: collectionChecksum,
    dump: collectionDump,
    components: uniqueTags,
  }
}

const proseTags = ['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p', 'a', 'strong', 'em', 's', 'code', 'span', 'blockquote', 'pre', 'hr', 'img', 'ul', 'ol', 'li', 'table', 'thead', 'tbody', 'tr', 'th', 'td']
function getMappedTag(tag: string, additionalTags: Record<string, string> = {}) {
  if (proseTags.includes(tag)) {
    return `prose-${tag}`
  }
  return additionalTags[tag] || tag
}
