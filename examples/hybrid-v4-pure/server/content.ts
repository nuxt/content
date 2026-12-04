import { createNuxtContent } from '@nuxt/content/server'
import fs from 'comark-content/sources/fs'

export const content = createNuxtContent({
  name: 'content',
  source: fs('content', { cwd: import.meta.rootDir }),
})
