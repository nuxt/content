import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { addPrerenderRoutes } from '@nuxt/kit'
import { handlerRoutes } from 'comark-content/server'
import defu from 'defu'
import type { Nuxt } from 'nuxt/schema'
import { CONTENT_BASE_PATH } from '../runtime/shared/constants'

/**
 * Prerender the manifest and snapshot of every instance into the server assets, which production cold starts hydrate from.
 * `isPublic` also publishes them, for the instances the browser hydrates.
 * On a host with a server, the instances `following` a branch aren't published: the browser follows the commit the handler serves.
 * Returns those instances, filled once Nitro knows whether the host has a server.
 */
export function setupSnapshots(nuxt: Nuxt, content: Parameters<typeof handlerRoutes>[0], names: string[], options: { isPublic: boolean, following: string[] }) {
  const follow: string[] = []
  addPrerenderRoutes([
    `${CONTENT_BASE_PATH}/manifest.json`,
    ...names.map(name => `${CONTENT_BASE_PATH}/manifest/${name}.json`),
    ...names.map(name => `${CONTENT_BASE_PATH}/snapshot/${name}.json`),
  ])
  nuxt.options.vite.define = defu(nuxt.options.vite.define, { 'import.meta.content.follow': '[]' })
  if (nuxt.options.dev) return follow

  // Only the handler answers them: a file from the build would shadow the commit it serves.
  const unprerendered = [...handlerRoutes(content).immutable, 'head']
  nuxt.options.nitro.prerender = defu(nuxt.options.nitro.prerender, {
    ignore: unprerendered.flatMap(section => [`${CONTENT_BASE_PATH}/${section}.json`, `${CONTENT_BASE_PATH}/${section}/`]),
  })

  // Snapshots go to server assets too: on serverless platforms public files only live on the CDN.
  nuxt.hook('nitro:init', async (nitro) => {
    const dir = join(nuxt.options.buildDir, 'content/prerender')
    nitro.options.serverAssets.push({ baseName: 'content', dir })
    // A static host only has the build's commit.
    if (!nitro.options.static) follow.push(...options.following)
    nuxt.options.vite.define!['import.meta.content.follow'] = JSON.stringify(follow)
    nitro.hooks.hook('prerender:generate', async (route) => {
      if (!route.route.startsWith(`${CONTENT_BASE_PATH}/`)) return
      const name = route.route.split('/').pop()!.replace(/\.json$/, '')
      // The merged `manifest.json` lists every instance.
      if (!options.isPublic || (route.route === `${CONTENT_BASE_PATH}/manifest.json` ? follow.length : follow.includes(name))) {
        route.skip = true
      }

      await mkdir(dir, { recursive: true })
      if (route.route === `${CONTENT_BASE_PATH}/manifest.json`) {
        await writeFile(join(dir, 'manifest.json'), route.contents!)
      }
      if (route.route.startsWith(`${CONTENT_BASE_PATH}/manifest/`)) {
        // Per-instance manifest, stored next to its snapshot for the withSnapshot loaders.
        await mkdir(join(dir, name), { recursive: true })
        await writeFile(join(dir, name, 'manifest.json'), route.contents!)
      }
      if (route.route.startsWith(`${CONTENT_BASE_PATH}/snapshot/`)) {
        await mkdir(join(dir, name), { recursive: true })
        await writeFile(join(dir, name, 'snapshot.json'), route.contents!)
        await writeFile(join(dir, `${name}.json`), route.contents!)
      }
    })
  })
  return follow
}
