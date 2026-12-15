import type { Resolver } from '@nuxt/kit'
import type { Nuxt } from 'nuxt/schema'
import node from './node'
import vercel from './vercel'

export interface Preset {
  name: 'node' | 'vercel'
  setup?: (nuxt: Nuxt, options: { resolve: Resolver['resolve'], following: string[] }) => void
}

export function resolvePreset(nuxt: Nuxt, name?: Preset['name']): Preset {
  if (name) return name === 'vercel' ? vercel : node
  const nitroPreset = process.env.NITRO_PRESET || nuxt.options.nitro.preset
  if (nitroPreset) return nitroPreset.includes('vercel') ? vercel : node
  return process.env.VERCEL ? vercel : node
}
