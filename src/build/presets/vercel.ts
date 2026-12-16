import { addNitroPlugin } from '@nuxt/kit'
import defu from 'defu'
import { CONTENT_BASE_PATH } from '../../runtime/shared/constants'
import type { Preset } from '.'

export default {
  name: 'vercel',
  setup(nuxt, { resolve, following }) {
    // In dev, `/__nuxt_content` reads in the module process, which Nitro can't see.
    if (nuxt.options.dev) return
    addNitroPlugin(resolve('./runtime/server/presets/vercel/cache-tags'))
    if (following.length) addNitroPlugin(resolve('./runtime/server/presets/vercel/warm-routes'))

    nuxt.hook('nitro:init', (nitro) => {
      if (!following.length || nitro.options.static) return
      // The head moves on `refresh()`, while a versioned route never changes once rendered.
      const setISR = (route: string, isr: boolean) => nitro.options.routeRules[`${CONTENT_BASE_PATH}/${route}`] = defu(nitro.options.routeRules[`${CONTENT_BASE_PATH}/${route}`], { isr })
      for (const route of ['head/**', 'manifest.json', 'manifest/**', 'snapshot/**']) setISR(route, false)
      setISR('at/**', true)
    })
  },
} satisfies Preset
