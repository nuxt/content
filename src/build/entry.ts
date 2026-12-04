import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { getLayerDirectories } from '@nuxt/kit'
import type { Nuxt } from 'nuxt/schema'

/** The first `server/content.ts`, from the project then its layers by priority, without its extension. */
export function resolveServerContentEntry(nuxt: Nuxt): string | undefined {
  return getLayerDirectories(nuxt).map(dirs => join(dirs.server, 'content')).find(path => existsSync(`${path}.ts`))
}

/** The first `app/content.ts`, from the project then its layers by priority, without its extension: it creates the `content` the app reads, as `server/content.ts` does the server one. */
export function resolveAppContentEntry(nuxt: Nuxt): string | undefined {
  return getLayerDirectories(nuxt).map(dirs => join(dirs.app, 'content')).find(path => existsSync(`${path}.ts`))
}

/** The first `app/content.worker.ts`, from the project then its layers by priority: it declares the instances `useNuxtContentWorker()` reads in a web worker. */
export function resolveWorkerContentEntry(nuxt: Nuxt): string | undefined {
  return getLayerDirectories(nuxt).map(dirs => join(dirs.app, 'content.worker.ts')).find(path => existsSync(path))
}
