import { addNitroPlugin } from '@nuxt/kit'
import type { Nuxt } from 'nuxt/schema'
import type { ModuleOptions } from '../types'

/** With `content.cacheTags`, tag each production response with the content it read. In dev, `/__nuxt_content` reads in the module process, which Nitro can't see. */
export function setupCacheTags(nuxt: Nuxt, cacheTags: ModuleOptions['cacheTags'], plugin: string) {
  if (cacheTags && !nuxt.options.dev) addNitroPlugin(plugin)
}
