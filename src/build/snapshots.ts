import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import defu from 'defu'
import type { Nuxt } from 'nuxt/schema'
import { CONTENT_BASE_PATH } from '../runtime/shared/constants'

export const unversionedRoute = (route: string) => route.replace(new RegExp(`^${CONTENT_BASE_PATH}/at/[^/]+`), CONTENT_BASE_PATH)

export function setupSnapshots(nuxt: Nuxt, names: string[], options: { isPublic: boolean, buildCommits: Record<string, string> }) {
  if (nuxt.options.dev) return

  nuxt.hook('nitro:init', (nitro) => {
    // Serverless cold starts can't read files from the CDN's filesystem.
    const dir = join(nuxt.options.buildDir, 'content/prerender')
    nitro.options.serverAssets.push({ baseName: 'content', dir })

    const isRedirected = (name: string) => !nitro.options.static && name in options.buildCommits
    const basePath = (name: string) => isRedirected(name) ? `${CONTENT_BASE_PATH}/at/${encodeURIComponent(options.buildCommits[name]!)}` : CONTENT_BASE_PATH

    if (names.some(isRedirected)) {
      const setISR = (route: string, isr: boolean) => nitro.options.routeRules[`${CONTENT_BASE_PATH}/${route}`] = defu(nitro.options.routeRules[`${CONTENT_BASE_PATH}/${route}`], { isr })
      // A site's catch-all ISR rule would cache redirects to the previous commit.
      for (const route of ['head/**', 'manifest.json', 'manifest/**', 'snapshot/**']) setISR(route, false)
      setISR('at/**', true)
    }

    nitro.hooks.hook('prerender:routes', (routes) => {
      for (const name of names) {
        const instanceBasePath = basePath(name)
        routes.add(`${instanceBasePath}/manifest/${name}.json`)
        routes.add(`${instanceBasePath}/snapshot/${name}.json`)
      }
      const fullManifest = names.length === 1 ? `${basePath(names[0]!)}/manifest.json` : `${CONTENT_BASE_PATH}/manifest.json`
      routes.add(fullManifest)
    })

    nitro.hooks.hook('prerender:generate', async (route) => {
      if (!route.route.startsWith(`${CONTENT_BASE_PATH}/`)) return
      const isVersioned = route.route.startsWith(`${CONTENT_BASE_PATH}/at/`)
      const path = unversionedRoute(route.route).slice(CONTENT_BASE_PATH.length)

      // Nitro prerenders a redirect as an empty file.
      if (isVersioned && !route.contents) {
        const message = `\`${route.route}\` redirected to a newer commit: the branch moved during the build. Build again.`
        route.error = Object.assign(new Error(message), { statusCode: 302, statusMessage: 'Found' })
        return
      }
      const name = path.split('/').pop()!.replace(/\.json$/, '')
      // A hub's manifest spans multiple commits, so no single SHA can version it.
      const isStaleAfterPush = path === '/manifest.json' && !isVersioned && names.some(isRedirected)
      if (!options.isPublic || isStaleAfterPush) {
        route.skip = true
      }

      await mkdir(dir, { recursive: true })
      if (path === '/manifest.json') {
        await writeFile(join(dir, 'manifest.json'), route.contents!)
      }
      if (path.startsWith('/manifest/')) {
        await mkdir(join(dir, name), { recursive: true })
        await writeFile(join(dir, name, 'manifest.json'), route.contents!)
      }
      if (path.startsWith('/snapshot/')) {
        await mkdir(join(dir, name), { recursive: true })
        await writeFile(join(dir, name, 'snapshot.json'), route.contents!)
        await writeFile(join(dir, `${name}.json`), route.contents!)
      }
    })
  })
}
