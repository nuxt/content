import { createContent, createContentHub } from 'comark-content/runtime'
import type { ContentClient } from 'comark-content/client'
import { createContentClient } from 'comark-content/client'
import snapshot from 'comark-content/sources/snapshot'
import type { ContentPlugin } from 'comark-content'
// Imported explicitly: Nuxt doesn't auto-import into `node_modules`.
import { $fetch, tryUseNuxtApp, useRequestFetch } from '#imports'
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
  const { basePath } = options
  if (basePath !== undefined) {
    return createContentClient({
      basePath,
      fetch(url, init) {
        // The client drops the leading slash when joining a root endpoint.
        if ((basePath === '' || basePath === '/') && !url.startsWith('/')) url = `/${url}`
        // A module-level client can serve multiple SSR requests.
        const fetch = /^\/(?![/\\\s])/.test(url) && tryUseNuxtApp()?.ssrContext ? useRequestFetch() : $fetch
        return fetch(url, init)
      },
    })
  }
  if (import.meta.server) {
    return createContentClient({ basePath: CONTENT_BASE_PATH, fetch: $fetch })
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
  const create = (name: string) => createContent(name, { source: snapshot(`${CONTENT_BASE_PATH}/snapshot/${name}.json`), plugins })
  if (names.length === 1) {
    const instance = create(names[0]!)
    const navigation = instance.navigation.bind(instance)
    // Keep instance plugins and match the single-source HTTP handler's name filter.
    return Object.assign(instance, {
      from(name: string) {
        if (name !== instance.name) throw new Error(`Unknown instance "${name}".`)
        return instance
      },
      async navigation(filter?: string | string[]) {
        if (!filter?.length) return navigation()
        const sources = typeof filter === 'string' ? [filter] : filter
        return sources.includes(instance.name) ? navigation() : []
      },
    }) as unknown as ContentClient
  }
  return createContentHub(names.map(create), { basePath: CONTENT_BASE_PATH }) as unknown as ContentClient
}
