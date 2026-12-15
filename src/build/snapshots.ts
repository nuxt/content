import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import defu from 'defu'
import type { Nuxt } from 'nuxt/schema'
import { CONTENT_BASE_PATH } from '../runtime/shared/constants'

/** A content route without its `at/<sha>` segment, such as `/__nuxt_content/snapshot/docs.json`. */
export const unversionedRoute = (route: string) => route.replace(new RegExp(`^${CONTENT_BASE_PATH}/at/[^/]+`), CONTENT_BASE_PATH)

/**
 * Prerender the manifest and snapshot of every instance into the server assets, which production cold starts hydrate from.
 * `isPublic` also publishes them, for the instances the browser hydrates.
 * On a host with a server, an instance following a branch is prerendered under `at/<sha>/` of its commit in `buildCommits`.
 */
export function setupSnapshots(nuxt: Nuxt, names: string[], options: { isPublic: boolean, buildCommits: Record<string, string> }) {
  if (nuxt.options.dev) return

  // Snapshots go to server assets too: on serverless platforms public files only live on the CDN.
  nuxt.hook('nitro:init', (nitro) => {
    const dir = join(nuxt.options.buildDir, 'content/prerender')
    nitro.options.serverAssets.push({ baseName: 'content', dir })
    // The handler redirects these instances' unversioned routes to `at/<live sha>/…`; a static host has no handler.
    const isRedirected = (name: string) => !nitro.options.static && name in options.buildCommits
    // `at/<sha>/…` holds one commit forever, so the build commit's files stay valid on the CDN after a push.
    const basePath = (name: string) => isRedirected(name) ? `${CONTENT_BASE_PATH}/at/${encodeURIComponent(options.buildCommits[name]!)}` : CONTENT_BASE_PATH

    if (names.some(isRedirected)) {
      // Mutated in place: the runtime config holds the same object. The site's own rules win.
      const setISR = (route: string, isr: boolean) => nitro.options.routeRules[`${CONTENT_BASE_PATH}/${route}`] = defu(nitro.options.routeRules[`${CONTENT_BASE_PATH}/${route}`], { isr })
      // A site's catch-all ISR would cache the `no-store` head and redirects to the live commit.
      for (const route of ['head/**', 'manifest.json', 'manifest/**', 'snapshot/**']) setISR(route, false)
      // Vercel's CDN ignores the handler's immutable `Cache-Control` and only caches an ISR route.
      setISR('at/**', true)
    }

    nitro.hooks.hook('prerender:routes', (routes) => {
      for (const name of names) {
        const instanceBasePath = basePath(name)
        routes.add(`${instanceBasePath}/manifest/${name}.json`)
        routes.add(`${instanceBasePath}/snapshot/${name}.json`)
      }
      // A single instance's full manifest is its own, so it's versioned too; a hub merges its instances' into one unversioned file.
      const fullManifest = names.length === 1 ? `${basePath(names[0]!)}/manifest.json` : `${CONTENT_BASE_PATH}/manifest.json`
      routes.add(fullManifest)
    })

    nitro.hooks.hook('prerender:generate', async (route) => {
      if (!route.route.startsWith(`${CONTENT_BASE_PATH}/`)) return
      const isVersioned = route.route.startsWith(`${CONTENT_BASE_PATH}/at/`)
      // The route without its base path and `at/<sha>`, such as `/snapshot/docs.json`.
      const path = unversionedRoute(route.route).slice(CONTENT_BASE_PATH.length)
      // The prerender stores a redirect's empty body: `at/<build sha>/…` redirects once a push moves the branch.
      if (isVersioned && !route.contents) {
        const message = `\`${route.route}\` redirected to a newer commit: the branch moved during the build. Build again.`
        route.error = Object.assign(new Error(message), { statusCode: 302, statusMessage: 'Found' })
        return
      }
      const name = path.split('/').pop()!.replace(/\.json$/, '')
      // A hub's `manifest.json` lists a redirected instance at the build commit forever.
      const isStaleAfterPush = path === '/manifest.json' && !isVersioned && names.some(isRedirected)
      // A skipped route stays off the CDN, but is still written to the server assets below.
      if (!options.isPublic || isStaleAfterPush) {
        route.skip = true
      }

      await mkdir(dir, { recursive: true })
      if (path === '/manifest.json') {
        await writeFile(join(dir, 'manifest.json'), route.contents!)
      }
      if (path.startsWith('/manifest/')) {
        // Per-instance manifest, stored next to its snapshot for the withSnapshot loaders.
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
