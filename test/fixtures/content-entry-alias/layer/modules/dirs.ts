import { fileURLToPath } from 'node:url'
import { defineNuxtModule } from '@nuxt/kit'

// Adds an alias the layer's `server/content.ts` imports, as comark-docs does for its highlighter.
export default defineNuxtModule({
  setup(_, nuxt) {
    nuxt.options.alias['#layer/dirs'] = fileURLToPath(new URL('../dirs', import.meta.url))
  },
})
