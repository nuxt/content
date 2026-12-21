import { createNuxtContent } from '@nuxt/content/server'
import fs from '@nuxt/content/sources/fs'

export const content = createNuxtContent({
  name: 'content',
  source: fs('content', { cwd: import.meta.rootDir }),
})
