import { addDevServerHandler, addServerHandler, getNitroVersion } from '@nuxt/kit'
import { readArtifact, type CacheArtifact, type Manifest } from 'comark-content'
import type { Nuxt } from 'nuxt/schema'
import { CONTENT_BASE_PATH } from '../runtime/shared/constants'
import type { ContentSurface } from '../runtime/shared/instances'
import { mediaResponse } from '../runtime/shared/media'
import { unversionedRoute } from './snapshots'

/** Serve the media files of `content` at their public path, and prerender them. */
export function setupMedia(nuxt: Nuxt, content: ContentSurface, handlerPath: string) {
  if (nuxt.options.dev) {
    addDevServerHandler({
      // Without a route, Nitro 2 mounts it on `/` as a prefix, and Nitro 3 as middleware: a route would be an exact match there.
      middleware: true,
      handler: { nuxt: event => mediaResponse(content, event.req.method, event.url.pathname) },
    })
  }
  else {
    addServerHandler({
      // Nitro 3 matches a middleware route exactly, and Nuxt 4 warns (NUXT_B9002) about one without a route; Nitro 2 reads `route` as a prefix.
      route: getNitroVersion(nuxt) === 3 ? '/**' : undefined,
      handler: { nuxt: handlerPath },
      middleware: true,
      env: ['dev', 'prerender', 'nitro-prerender'],
    })
  }

  nuxt.hook('nitro:init', async (nitro) => {
    nitro.hooks.hook('prerender:routes', (routes) => {
      nitro.hooks.hook('prerender:generate', async (route) => {
        if (unversionedRoute(route.route) === `${CONTENT_BASE_PATH}/manifest.json`) {
          const artifact = JSON.parse(route.contents!) as CacheArtifact
          const manifest = await readArtifact<Manifest>(artifact)

          const medias = Object.values(manifest.items).filter(item => item.meta.kind === 'media')
          for (const media of medias) {
            routes.add(media.path)
          }
        }
      })
    })
  })
}
