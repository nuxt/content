import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { getLayerDirectories, useLogger } from '@nuxt/kit'
import type { Nuxt } from 'nuxt/schema'

const logger = useLogger('@nuxt/content')

export type ContentEntry = {
  type: 'server'
  /** The `server/content.ts`, without its extension. */
  path: string
} | {
  type: 'config'
  /** v3 `content.config.ts` files, from lowest to highest priority. */
  paths: string[]
} | {
  type: 'default'
}

/**
 * The first `server/content.ts`, from the project then its layers by priority.
 * Without one, the v3 `content.config.ts` of every layer, which `compatibilityVersion: 4` ignores.
 */
export function resolveContentEntry(nuxt: Nuxt, compatibilityVersion: 3 | 4): ContentEntry {
  const server = getLayerDirectories(nuxt).map(dirs => join(dirs.server, 'content.ts')).find(path => existsSync(path))
  const configs = resolveLayerContentConfigs(nuxt)
  if (compatibilityVersion === 4 && configs.length) {
    logger.warn(`\`content.config.ts\` is ignored with \`content.compatibilityVersion: 4\`, declare its sources in \`server/content.ts\`: ${configs.map(path => `\`${path}\``).join(', ')}`)
  }
  if (server) return { type: 'server', path: server.slice(0, -'.ts'.length) }
  if (compatibilityVersion === 3 && configs.length) return { type: 'config', paths: configs }
  return { type: 'default' }
}

/**
 * Collect the v3 `content.config.ts` of every layer, ordered from lowest to
 * highest priority (the project itself comes last) so later configs override
 * collections of the same name — matching v3's layer behaviour.
 */
function resolveLayerContentConfigs(nuxt: Nuxt): string[] {
  return [...nuxt.options._layers]
    .reverse()
    .map(layer => join(layer.config.rootDir, 'content.config.ts'))
    .filter((path, index, paths) => existsSync(path) && paths.indexOf(path) === index)
}

/** The `app/content.ts`, without its extension: it creates the `content` the app reads, as `server/content.ts` does the server one. */
export function resolveAppContentEntry(nuxt: Nuxt, compatibilityVersion: 3 | 4): string | undefined {
  return resolveAppFile(nuxt, 'content.ts', compatibilityVersion)?.slice(0, -'.ts'.length)
}

/** The `app/content.worker.ts`: it declares the instances `useNuxtContentWorker()` reads in a web worker. */
export function resolveWorkerContentEntry(nuxt: Nuxt, compatibilityVersion: 3 | 4): string | undefined {
  return resolveAppFile(nuxt, 'content.worker.ts', compatibilityVersion)
}

/** The first `app/<file>`, from the project then its layers by priority, so a layer can ship it. */
function resolveAppFile(nuxt: Nuxt, file: string, compatibilityVersion: 3 | 4): string | undefined {
  const path = getLayerDirectories(nuxt).map(dirs => join(dirs.app, file)).find(path => existsSync(path))
  if (path && compatibilityVersion !== 4) {
    logger.warn(`\`app/${file}\` is only used with \`compatibilityVersion: 4\`, ignoring it.`)
    return
  }
  return path
}
