import { addImports, addTemplate, resolvePath } from '@nuxt/kit'
import defu from 'defu'
import type { Nuxt } from 'nuxt/schema'

/**
 * Bundle `app/content.worker.ts` into a web worker, which Vite builds from a generated entry as its own chunk.
 * Only the worker imports the file, so its plugins never reach the app's bundle.
 */
export async function setupWorker(nuxt: Nuxt, options: { entry: string, names: string[], follow: string[], runtime: string, client: string }) {
  const runtime = await resolvePath(options.runtime)
  // Written to disk: Vite bundles workers without Nuxt's plugins, which serve the other templates from memory.
  const entry = addTemplate({
    // Names the worker's chunk, `content-worker-<hash>.js`.
    filename: 'content/content-worker.mjs',
    write: true,
    getContents: () => [
      `import definition from ${JSON.stringify(options.entry)}`,
      `import { startNuxtContentWorker } from ${JSON.stringify(runtime)}`,
      // The `app.baseURL` of the build: a base set at runtime with `NUXT_APP_BASE_URL` isn't supported.
      `startNuxtContentWorker(definition, ${JSON.stringify(options.names)}, ${JSON.stringify(nuxt.options.app.baseURL)}, ${JSON.stringify(options.follow)})`,
    ].join('\n') + '\n',
  })
  // A `#` alias would be read as a URL hash by `new URL()`.
  nuxt.options.alias['@nuxt/content/worker-entry'] = entry.dst
  // `useNuxtContentWorker()` defaults to every instance, without fetching the manifest.
  nuxt.options.vite.define = defu(nuxt.options.vite.define, { 'import.meta.content.sources': JSON.stringify(options.names) })
  // Written by the worker bundle, which Vite builds before the app's manifest.
  const workerFiles = new Set<string>()
  // Vite lists the worker as an asset of the app's entry, which Nuxt would preload on every page.
  nuxt.hook('build:manifest', (manifest) => {
    const assetsDir = nuxt.options.app.buildAssetsDir.replace(/^\/+|\/+$/g, '')
    for (const chunk of Object.values(manifest)) {
      // Matched by file: the manifest entry of a worker has no `name` or `src`, and its `file` is relative to `buildAssetsDir`.
      if (workerFiles.has(assetsDir ? `${assetsDir}/${chunk.file}` : chunk.file)) {
        chunk.preload = false
        chunk.prefetch = false
      }
    }
  })
  addImports({ name: 'useNuxtContentWorker', from: options.client })

  nuxt.options.vite.optimizeDeps = defu(nuxt.options.vite.optimizeDeps, {
    // Pre-bundled, it can't find its `sqlite3.wasm` next to it.
    exclude: ['@sqlite.org/sqlite-wasm'],
  })
  const workerPlugins = nuxt.options.vite.worker?.plugins
  nuxt.options.vite.worker = {
    ...nuxt.options.vite.worker,
    // Vite flattens nested and pending plugin lists, so the app's are kept as one entry.
    plugins: () => [workerPlugins?.(), contentWorkerPlugin(entry.dst, workerFiles)],
  }
}

/**
 * Records the content worker's output file, and drops sqlite-wasm's unused files from it.
 * sqlite-wasm references its Worker1 API and OPFS helper with `new URL(…, import.meta.url)`, so Vite emits both.
 * An in-memory database loads neither, so they throw instead; sqlite-wasm catches the failed OPFS install.
 * TODO: use the plugin from comark-content once it ships there.
 */
function contentWorkerPlugin(entry: string, files: Set<string>) {
  const sqliteFiles = /new URL\("(sqlite3-worker1\.mjs|sqlite3-opfs-async-proxy\.js)", import\.meta\.url\)/
  // Vite creates the worker plugins for each worker bundle: only the content worker's rewrites, the app's other workers keep both files.
  let active = false
  return {
    name: 'nuxt-content:worker',
    enforce: 'pre' as const,
    buildStart(options: { input: string[] | Record<string, string> }) {
      active = Object.values(options.input).includes(entry)
    },
    generateBundle(_: unknown, bundle: Record<string, { type: string, isEntry?: boolean, fileName: string }>) {
      for (const chunk of Object.values(bundle)) {
        if (active && chunk.type === 'chunk' && chunk.isEntry) files.add(chunk.fileName)
      }
    },
    transform: {
      filter: { id: /[\\/]@sqlite\.org[\\/]sqlite-wasm[\\/]/, code: sqliteFiles },
      handler: (code: string) => active ? code.replace(new RegExp(sqliteFiles, 'g'), (_, file: string) => `(() => { throw new Error(${JSON.stringify(`\`${file}\` isn't bundled with the Nuxt Content worker.`)}) })()`) : undefined,
    },
  }
}
