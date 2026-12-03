import { createNuxtContent } from '@nuxt/content/app'

// Browser navigations read the prerendered snapshot instead of calling the server.
export const content = createNuxtContent()
