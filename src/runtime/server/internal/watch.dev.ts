import { content } from '#content/server'
import type { ContentSurface } from '../content'

interface NitroApp {
  hooks: { hook: (name: 'close', fn: () => Promise<void>) => void }
}

// The module process watches its own instance for `/__nuxt_content` and HMR; server code reads this one.
export default (nitroApp: NitroApp) => {
  const unwatch = (content as ContentSurface).watch()
  nitroApp.hooks.hook('close', async () => (await unwatch)())
}
