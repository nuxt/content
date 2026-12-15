import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { addPrerenderRoutes } from '@nuxt/kit'
import type { Nuxt } from 'nuxt/schema'
import { CONTENT_BASE_PATH } from '../runtime/shared/constants'
import type { ContentReader } from './content'

/**
 * Prerender the manifest and snapshot of every instance into the server assets, which production cold starts hydrate from.
 * `isPublic` also publishes them, for the instances the browser hydrates.
 * The prerender reads each instance at the commit `readContent` read, even if a push moved its branch since.
 */
export function setupSnapshots(nuxt: Nuxt, names: string[], isPublic: boolean, readContent: ContentReader | undefined) {
  // Before Nitro creates the prerender build, which copies this config.
  nuxt.hook('nitro:config', async (config) => {
    const reads = await Promise.all([...(await readContent?.() ?? [])].map(async ([name, read]) => [name, (await read.catch(() => undefined))?.manifest.ref]))
    config.replace = { ...config.replace, 'import.meta.content.refs': JSON.stringify(Object.fromEntries(reads.filter(([, ref]) => ref))) }
  })
  addPrerenderRoutes([
    `${CONTENT_BASE_PATH}/manifest.json`,
    ...names.map(name => `${CONTENT_BASE_PATH}/manifest/${name}.json`),
    ...names.map(name => `${CONTENT_BASE_PATH}/snapshot/${name}.json`),
  ])
  if (nuxt.options.dev) return

  // Snapshots go to server assets too: on serverless platforms public files only live on the CDN.
  nuxt.hook('nitro:init', async (nitro) => {
    const dir = join(nuxt.options.buildDir, 'content/prerender')
    nitro.options.serverAssets.push({ baseName: 'content', dir })
    nitro.hooks.hook('prerender:generate', async (route) => {
      if (!route.route.startsWith(`${CONTENT_BASE_PATH}/`)) return
      if (!isPublic) {
        route.skip = true
      }

      await mkdir(dir, { recursive: true })
      if (route.route === `${CONTENT_BASE_PATH}/manifest.json`) {
        await writeFile(join(dir, 'manifest.json'), route.contents!)
      }
      if (route.route.startsWith(`${CONTENT_BASE_PATH}/manifest/`)) {
        // Per-instance manifest, stored next to its snapshot for the withSnapshot loaders.
        const name = route.route.split('/').pop()!.replace(/\.json$/, '')
        await mkdir(join(dir, name), { recursive: true })
        await writeFile(join(dir, name, 'manifest.json'), route.contents!)
      }
      if (route.route.startsWith(`${CONTENT_BASE_PATH}/snapshot/`)) {
        const file = route.route.split('/').pop()!
        const name = file.replace(/\.json$/, '')
        await mkdir(join(dir, name), { recursive: true })
        await writeFile(join(dir, name, 'snapshot.json'), route.contents!)
        await writeFile(join(dir, file), route.contents!)
      }
    })
  })
}
