import { comarkContent, contentHub } from 'comark-content/runtime'
import type { ContentClient } from 'comark-content/client'
import { createContentClient } from 'comark-content/client'
import snapshot from 'comark-content/sources/snapshot'
import type { ContentPlugin } from 'comark-content'
// Imported explicitly: Nuxt doesn't auto-import into `node_modules`.
import { $fetch } from '#imports'
import { CONTENT_BASE_PATH } from '../shared/constants'

export interface NuxtAppContentOptions {
  /** Plugins of the browser instance, created from the prerendered snapshot. Every instance of a hub gets them. */
  plugins?: ContentPlugin<any>[]
}

/**
 * Create the `content` the app reads, in `app/content.ts`, for `compatibilityVersion: 4`.
 * In the browser it reads its own instances, hydrated from the prerendered snapshots, instead of reading through the server.
 */
export function createNuxtContent(options: NuxtAppContentOptions = {}): ContentClient {
  if (import.meta.server) {
    return createContentClient({ basePath: CONTENT_BASE_PATH, fetch: $fetch })
  }
  // The module inlines the instance names at build time: this call can't `await` the manifest that lists them.
  return createContentFromSnapshot(import.meta.content.sources, options.plugins)
}

/**
 * A `content` for the browser: one instance per name, or a hub of them.
 * Each instance loads its prerendered snapshot on the first read and gets the same plugins, so a hub shares one database.
 * An instance following a branch loads the commit the server serves instead.
 * @internal
 */
export function createContentFromSnapshot(names: string[], plugins?: ContentPlugin<any>[]): ContentClient {
  const create = (name: string, manifest?: string) => comarkContent(name, {
    source: import.meta.content.follow.includes(name)
      ? snapshot({ url: CONTENT_BASE_PATH, name })
      : snapshot(`${CONTENT_BASE_PATH}/snapshot/${name}.json`, manifest),
    plugins,
  })
  if (names.length === 1) {
    return create(names[0]!, `${CONTENT_BASE_PATH}/manifest.json`) as unknown as ContentClient
  }
  // A per-instance manifest isn't always available: the hub merges them on demand.
  return contentHub(names.map(name => create(name)), { basePath: CONTENT_BASE_PATH }) as unknown as ContentClient
}
