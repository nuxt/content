import { rm } from 'node:fs/promises'
import { join } from 'node:path'
import MyModule from '../../../src/module'

export default defineNuxtConfig({
  modules: [
    MyModule,
  ],
  // As for an installed module: Nuxt doesn't auto-import in files under `node_modules`.
  imports: { transform: { exclude: [/[\\/]src[\\/]runtime[\\/]/] } },
  content: {
    compatibilityVersion: 4,
  },
  nitro: {
    // Vercel Build Output: public files go to the CDN, everything else to one function.
    preset: 'vercel',
    // As for an installed module: Nitro doesn't auto-import in files under `node_modules`.
    imports: { exclude: [/\/src\/runtime\//] },
  },
  hooks: {
    // As `nuxi build`, which empties the build directory once Nuxt is ready.
    'ready': nuxt => rm(join(nuxt.options.buildDir, 'content'), { recursive: true, force: true }),
    // A push after the module read the branch, before the prerender reads it.
    'nitro:build:before': () => {
      (globalThis as { __livePrerender?: { head: string, listings: number } }).__livePrerender = { head: 'd3', listings: 0 }
    },
  },
})
