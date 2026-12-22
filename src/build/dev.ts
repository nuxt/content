import { addDevServerHandler, addNitroPlugin, addPlugin, addTemplate, addTypeTemplate } from '@nuxt/kit'
import type { Nuxt } from 'nuxt/schema'
import { DEV_BASE_PATH } from '../runtime/shared/constants'
import { HMR_REMOVE_EVENT, HMR_UPDATE_EVENT, type ContentHmrRemove, type ContentHmrUpdate } from '../runtime/shared/hmr'
import { instancesOf, type ContentSurface } from '../runtime/shared/instances'

/** In dev, serve `content`, the module's own instance, and push the changes it watches to the browser. */
export async function setupDev(nuxt: Nuxt, content: ContentSurface, options: { watch: boolean, appEntry: string, hmrPlugin: string, watchPlugin: string }) {
  // Typed unconditionally so the HMR plugin typechecks; only generated and used when HMR is on.
  addTypeTemplate({
    filename: 'content/client.d.ts',
    getContents: () => `export declare const content: unknown\n`,
  })
  if (!nuxt.options.dev) return

  // The portable `nuxt` variant receives a web-standard event, so this works on h3 v1 and v2 alike.
  // Kit also registers `DEV_BASE_PATH` on Nitro 2, which matches it as a prefix.
  addDevServerHandler({ route: `${DEV_BASE_PATH}/**`, handler: { nuxt: event => content.handler(event.req) } })

  // HMR rides on the content watcher, so `watch: false` disables both.
  if (!options.watch) return
  // Lets the HMR plugin lazily load the same client `content` the auto-import resolves to.
  addTemplate({
    filename: 'content/client.mjs',
    getContents: () => `export { content } from ${JSON.stringify(options.appEntry)}\n`,
  })
  addPlugin({ src: options.hmrPlugin, mode: 'client' })
  pushChanges(nuxt, content)
  nuxt.hook('close', await content.watch())
  addNitroPlugin(options.watchPlugin)
}

/** Push watched content changes over Vite's HMR channel, which the HMR plugin applies to the browser instance. */
function pushChanges(nuxt: Nuxt, content: ContentSurface) {
  let send: ((event: string, data: unknown) => void) | undefined
  nuxt.hook('vite:serverCreated', (server, { isClient }) => {
    if (isClient) {
      send = (event, data) => server.ws.send({ type: 'custom', event, data })
    }
  })

  for (const instance of instancesOf(content)) {
    instance.hooks.hook('watch:file:update', (source, key, file) => {
      send?.(HMR_UPDATE_EVENT, { source, key: `${source}/${key}`, file } satisfies ContentHmrUpdate)
    })
    instance.hooks.hook('watch:file:remove', (source, key) => {
      send?.(HMR_REMOVE_EVENT, { source, key: `${source}/${key}` } satisfies ContentHmrRemove)
    })
  }
}
