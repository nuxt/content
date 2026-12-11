import { comarkContent, contentHub } from 'comark-content/runtime'
import snapshot from 'comark-content/sources/snapshot'
import { serveContentWorker } from 'comark-content/worker'
import type { ContentPlugin } from 'comark-content'
import { CONTENT_BASE_PATH } from '../../shared/constants'

export { default as sqliteFullTextSearch } from 'comark-content/plugins/sqlite-full-text-search'
export { default as sqliteWasm } from 'comark-content/database/sqlite-wasm'

export interface NuxtContentWorkerOptions {
  /** Plugins of every instance in the worker, hydrated from the prerendered snapshots. Pass one database to rank a hub as one index. */
  plugins?: ContentPlugin<any>[]
}

/**
 * Declare the content instances that run in a web worker, in `app/content.worker.ts`.
 * The file is only evaluated in the worker, so its plugins (and sqlite-wasm) stay out of the app's bundle.
 */
export function createNuxtContentWorker<T extends NuxtContentWorkerOptions>(options: T): T {
  return options
}

/** Base path of each instance's snapshot, by instance name. */
export type NuxtContentWorkerBasePaths = Record<string, string | undefined>

/**
 * Serve the instances of `app/content.worker.ts` to `useNuxtContentWorker()`, from the generated worker entry.
 * Each instance loads its snapshot on its first read, so only the instances read are downloaded.
 * The instances in `follow` load the commit the server serves, unless given a base path.
 * @internal
 */
export function startNuxtContentWorker(options: NuxtContentWorkerOptions, names: string[], baseURL: string, follow: string[]) {
  const prerendered = `${baseURL.replace(/\/+$/, '')}${CONTENT_BASE_PATH}`
  // The first message carries the base paths.
  globalThis.addEventListener('message', ({ data }: MessageEvent<{ basePaths?: NuxtContentWorkerBasePaths }>) => {
    serveContentWorker(contentHub(
      names.map(name => comarkContent(name, {
        source: !data.basePaths?.[name] && follow.includes(name)
          ? snapshot({ url: prerendered, name })
          : snapshot(`${(data.basePaths?.[name] ?? prerendered).replace(/\/+$/, '')}/snapshot/${name}.json`),
        plugins: options.plugins,
      })),
      { basePath: CONTENT_BASE_PATH },
    ))
  }, { once: true })
}
