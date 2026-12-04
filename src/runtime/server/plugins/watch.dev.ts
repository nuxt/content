// Only Nitro 2 is installed here; the type import is erased, and Nitro 3's app has the same `close` hook.
import type { NitroApp } from 'nitropack/types'
import { content } from '#content/server'
import type { ContentSurface } from '../../shared/instances'

// The module process watches its own instance for `/__nuxt_content` and HMR; server code reads this one.
export default (nitroApp: NitroApp) => {
  const unwatch = (content as ContentSurface).watch()
  nitroApp.hooks.hook('close', async () => (await unwatch)())
}
