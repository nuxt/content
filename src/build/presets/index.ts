import type { Resolver } from '@nuxt/kit'
import type { Nuxt } from 'nuxt/schema'
import node from './node'
import vercel from './vercel'

export interface Preset {
  name: 'node' | 'vercel'
  setup?: (nuxt: Nuxt, options: { resolve: Resolver['resolve'], following: string[] }) => void
}

/** `vercel` when Nitro targets Vercel, or the build runs on Vercel without a Nitro preset; `node` otherwise. */
export function resolvePreset(nuxt: Nuxt): Preset {
  // Nitro's order: Nuxt passes `nitro.preset` as an override, which beats the environment.
  const nitroPreset = nuxt.options.nitro.preset || process.env.NITRO_PRESET || process.env.SERVER_PRESET
  if (nitroPreset) return nitroPreset.includes('vercel') ? vercel : node
  return process.env.VERCEL ? vercel : node
}
