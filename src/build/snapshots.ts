import { mkdir, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { addPrerenderRoutes } from '@nuxt/kit'
import type { Nuxt } from 'nuxt/schema'
import { CONTENT_BASE_PATH } from '../runtime/shared/constants'
import type { ContentReader } from './content'

/**
 * Prerender the manifest and snapshot of every instance into the server assets, which production cold starts hydrate from.
 * `isPublic` also publishes them, for the instances the browser hydrates.
 * The prerender reads each instance at the commit `readContent` read, even if a push moved its branch since.
 * With `reuseRead`, it starts from that read instead of reading the sources again.
 */
export function setupSnapshots(nuxt: Nuxt, names: string[], isPublic: boolean, readContent: ContentReader | undefined, reuseRead: boolean) {
  const reads = async () => Promise.all([...(await readContent?.() ?? [])].map(async ([name, read]) => [name, await read.catch(() => undefined)] as const))
  const dir = reuseRead && readContent ? join(nuxt.options.buildDir, 'content/read') : null
  // Before Nitro creates the prerender build, which copies this config.
  nuxt.hook('nitro:config', async (config) => {
    config.replace = {
      ...config.replace,
      'import.meta.content.refs': JSON.stringify(Object.fromEntries((await reads()).flatMap(([name, read]) => read?.manifest.ref ? [[name, read.manifest.ref]] : []))),
      'import.meta.content.read': JSON.stringify(dir),
    }
  })
  // Written here, as `nuxi build` empties the build directory after `nitro:config`.
  if (dir) {
    nuxt.hook('nitro:build:before', async () => {
      // A previous build's read of an instance that failed this time must not be prerendered.
      await rm(dir, { recursive: true, force: true })
      await Promise.all((await reads()).map(async ([name, read]) => {
        if (!read) return
        await mkdir(join(dir, name), { recursive: true })
        await writeFile(join(dir, name, 'manifest.json'), JSON.stringify(read.manifest))
        await writeFile(join(dir, name, 'snapshot.json'), JSON.stringify(read.snapshot))
      }))
    })
  }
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
