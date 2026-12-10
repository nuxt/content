import { defineNuxtModule, createResolver, addServerImports, addServerHandler, addImports, getNitroVersion, resolveServerVariant } from '@nuxt/kit'
import defu from 'defu'
import { setupAnchorLinks } from './build/anchor-links'
import { setupComponents } from './build/components'
import { cloneContent, createContentReader, importContent } from './build/content'
import { setupDev } from './build/dev'
import { resolveAppContentEntry, resolveServerContentEntry, resolveWorkerContentEntry } from './build/entry'
import { resolveHighlightOptions, setupHighlight } from './build/highlight'
import { setupMedia } from './build/media'
import { setupSnapshots } from './build/snapshots'
import { resolveTocOptions } from './build/toc'
import { setupTypes } from './build/typegen'
import { setupV3, warnIgnoredContentConfigs } from './build/v3'
import { setupWorker } from './build/worker'
import { CONTENT_BASE_PATH, DEV_BASE_PATH } from './runtime/shared/constants'
import { instancesOf } from './runtime/shared/instances'
import type { ModuleOptions } from './types'

export type * from './types'
export type * from './runtime/v3/types'

export default defineNuxtModule<ModuleOptions>({
  meta: {
    name: '@nuxt/content',
    configKey: 'content',
    // Server handlers are written against `nuxt/server`.
    compatibility: { nuxt: '>=4.6.0' },
  },
  defaults: {
    watch: true,
    compatibilityVersion: 3,
  },
  async setup(options, nuxt) {
    const { resolve } = createResolver(import.meta.url)

    /**
     * Entry files
     */
    const projectServerEntry = resolveServerContentEntry(nuxt)
    const projectAppEntry = resolveAppContentEntry(nuxt)
    const projectWorkerEntry = resolveWorkerContentEntry(nuxt)
    const v3 = options.compatibilityVersion === 3
      ? setupV3(nuxt, resolve, { serverEntry: projectServerEntry, appEntry: projectAppEntry, workerEntry: projectWorkerEntry })
      : undefined
    if (!v3) warnIgnoredContentConfigs(nuxt)
    const serverEntry = projectServerEntry ?? v3?.serverEntry ?? resolve('./runtime/server/entries/default')
    const appEntry = v3?.appEntry ?? projectAppEntry ?? resolve('./runtime/app/entries/default')
    const workerEntry = v3 ? undefined : projectWorkerEntry

    /**
     * Build config
     */
    const highlight = await resolveHighlightOptions(options.build?.markdown?.highlight, nuxt)
    setupHighlight(nuxt, highlight, resolve('./runtime/server/highlight/plugin'))
    const toc = resolveTocOptions(options.build?.markdown?.toc)
    const anchorLinks = setupAnchorLinks(options.renderer?.anchorLinks, nuxt)

    /**
     * Runtime contract: Nitro and the module process resolve these the same way in the server files.
     */
    const defines = {
      'import.meta.rootDir': nuxt.options.rootDir,
      'import.meta.content.compatibilityVersion': options.compatibilityVersion,
      'import.meta.content.highlight': highlight,
      'import.meta.content.toc': toc,
      'import.meta.content.anchorLinks': anchorLinks,
      ...v3?.defines,
    }
    const alias = {
      // Point the entries' imports at the runtime: the package exports target `dist/runtime/*.js`, which a stubbed build doesn't emit.
      '@nuxt/content/server': resolve('./runtime/server/content'),
      ...v3?.alias,
    }

    nuxt.options.nitro.replace = defu(nuxt.options.nitro.replace, Object.fromEntries(Object.entries(defines).map(([key, value]) => [key, JSON.stringify(value)])))
    nuxt.options.nitro.alias = defu(nuxt.options.nitro.alias, {
      ...alias,
      '#content/server': serverEntry,
      // Kit picks the Nitro 3 file on Nuxt 5, so Nuxt doesn't apply its Nitro v2 compatibility layer to the module.
      '#content/storage': resolveServerVariant({
        nitro3: resolve('./runtime/server/storage.nitro3'),
        nitro2: resolve('./runtime/server/storage.nitro2'),
      }),
    })
    // The client runtime uses top-level `await`, which Nitro 2's default `es2019` rejects in chunks outside `node_modules`.
    // Nitro 3 targets `esnext` and ignores `esbuild`.
    if (getNitroVersion(nuxt) !== 3) {
      nuxt.options.nitro.esbuild = defu(nuxt.options.nitro.esbuild, {
        options: { target: 'es2022' },
      })
    }

    /**
     * Server
     */
    const imported = await importContent(serverEntry, {
      defines: { ...defines, 'import.meta.dev': nuxt.options.dev },
      // The app's aliases first, so the module's own win.
      // `#content/highlight` is a Nitro template: the module process loads any bundled Shiki theme and language by name instead.
      alias: { ...nuxt.options.alias, ...alias, '#content/highlight': resolve('./runtime/server/highlight/node') },
    })
    // The module's own instance, so the dev base path and plugins don't mutate the one Nitro imports.
    const content = cloneContent(imported, {
      basePath: DEV_BASE_PATH + CONTENT_BASE_PATH,
      plugins: v3?.modulePlugins(imported) ?? [],
    })
    const names = instancesOf(content).map(instance => instance.name)
    // A source following a branch, such as `forge({ ref: lastCommit('main') })`, serves newer commits than the build snapshot a browser instance reads.
    // TODO: lift these errors once browser instances can load the server's current commit (https://github.com/comarkdown/comark-content/pull/200).
    const following = instancesOf(content).find(instance => instance.getSource()?.followRef)?.name
    if (following && v3) {
      throw new Error(`\`${following}\` follows a branch, which needs \`content.compatibilityVersion: 4\`: with 3, the browser reads the snapshot written at build.`)
    }
    if (following && projectAppEntry) {
      throw new Error(`\`${following}\` follows a branch, which a browser instance from \`app/content.ts\` can't do: it reads the snapshot written at build and would stay on that commit.`)
    }
    // A build reads every document once, shared by the types and components templates.
    const readContent = !nuxt.options.dev && !nuxt.options._prepare ? createContentReader(content) : undefined
    // The prerender reads the commit the types and components come from, even if a push moved the branch since.
    nuxt.hook('nitro:config', async (config) => {
      const reads = await Promise.all([...(await readContent?.() ?? [])].map(async ([name, read]) => [name, (await read.catch(() => undefined))?.manifest.ref]))
      config.replace = { ...config.replace, 'import.meta.content.refs': JSON.stringify(Object.fromEntries(reads.filter(([, ref]) => ref))) }
    })

    // Published only when the browser hydrates instances from them.
    setupSnapshots(nuxt, names, !!(projectAppEntry || workerEntry || v3))
    addServerImports({ name: 'content', from: serverEntry })
    addServerHandler({ route: `${CONTENT_BASE_PATH}/**`, handler: { nuxt: resolve(`./runtime/server/handlers/api${nuxt.options.dev ? '.dev' : ''}`) } })

    /**
     * App
     */
    addImports({ name: 'content', from: appEntry })
    nuxt.options.alias['@nuxt/content/app'] = resolve('./runtime/app/content')
    nuxt.options.alias['@nuxt/content/worker'] = resolve('./runtime/app/worker/index')
    nuxt.options.vite.define = defu(nuxt.options.vite.define, {
      'import.meta.content.compatibilityVersion': JSON.stringify(options.compatibilityVersion),
      // The instance names, inlined for `app/content.ts`: it can't `await` the manifest that lists them.
      ...(!v3 && projectAppEntry && { 'import.meta.content.sources': JSON.stringify(names) }),
    })
    // Bundled so it shares the app's Vue on the server: left external (pnpm), it loads its own and can't see app components.
    nuxt.options.build.transpile.push('@comark/vue')
    setupComponents(nuxt, { document: resolve('./runtime/app/components/ContentDocument'), binding: resolve('./runtime/app/components/Binding') }, readContent)
    if (workerEntry) {
      await setupWorker(nuxt, { entry: workerEntry, names, runtime: resolve('./runtime/app/worker/index'), client: resolve('./runtime/app/worker/client') })
    }

    /**
     * Dev, types and media
     */
    await setupDev(nuxt, content, {
      watch: options.watch!,
      appEntry,
      hmrPlugin: resolve('./runtime/app/plugins/hmr.client'),
      watchPlugin: resolve('./runtime/server/plugins/watch.dev'),
    })
    setupTypes(nuxt, content, { readContent, ...v3?.typegen })
    if (!nuxt.options._prepare && 'media' in content && content.media) {
      setupMedia(nuxt, content, resolve('./runtime/server/handlers/media'))
    }
  },
})
