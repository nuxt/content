import { useLogger } from '@nuxt/kit'
import type { Preset } from '.'

export default {
  name: 'node',
  followRef: false,
  setup(nuxt, { following, isPublic }) {
    if (!following.length || !isPublic || nuxt.options.dev) return
    nuxt.hook('nitro:init', (nitro) => {
      if (nitro.options.static) return
      useLogger('@nuxt/content').warn(`\`${following[0]}\` follows a branch, but the browser keeps reading the snapshot written at build: only the \`vercel\` preset follows it in the browser.`)
    })
  },
} satisfies Preset
