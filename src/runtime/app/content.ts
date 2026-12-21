import { comarkContent, contentHub } from 'comark-content/runtime'
import type { ContentClient } from 'comark-content/client'
import { createContentClient } from 'comark-content/client'
import snapshot from 'comark-content/sources/snapshot'
import type { ContentPlugin } from 'comark-content'
// Imported explicitly: Nuxt doesn't auto-import into `node_modules`.
import { $fetch } from '#imports'
import { CONTENT_BASE_PATH } from '../shared/constants'

export interface NuxtAppContentOptions {
  /** Read from this endpoint on both server and client, bypassing browser snapshots and their plugins. */
  basePath?: string
  /** Plugins of the browser instance, created from the prerendered snapshot. Every instance of a hub gets them. */
  plugins?: ContentPlugin<any>[]
}

/**
 * Create the `content` the app reads, in `app/content.ts`, for `compatibilityVersion: 4`.
 * By default, the browser reads from prerendered snapshots.
 */
export function createNuxtContent(options: NuxtAppContentOptions = {}): ContentClient {
  if (import.meta.server || options.basePath !== undefined) {
    return createContentClient({ basePath: options.basePath ?? CONTENT_BASE_PATH, fetch: $fetch })
  }
  // The module inlines the instance names at build time: this call can't `await` the manifest that lists them.
  return createContentFromSnapshot(import.meta.content.sources, options.plugins)
}

/**
 * A `content` for the browser: one instance per name, or a hub of them.
 * Each instance loads its prerendered snapshot on the first read and gets the same plugins, so a hub shares one database.
 * @internal
 */
export function createContentFromSnapshot(names: string[], plugins?: ContentPlugin<any>[]): ContentClient {
  // A push between separate manifest and snapshot requests could mix commits.
  const create = (name: string) => comarkContent(name, { source: snapshot(`${CONTENT_BASE_PATH}/snapshot/${name}.json`), plugins })
  if (names.length === 1) {
    return create(names[0]!) as unknown as ContentClient
  }
  return contentHub(names.map(create), { basePath: CONTENT_BASE_PATH }) as unknown as ContentClient
}
