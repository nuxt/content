import { createNuxtContent } from '@nuxt/content/server'
import fs from 'comark-content/sources/fs'

export const content = createNuxtContent({
  mode: 'server-only',
  source: fs('content', { cwd: import.meta.rootDir }),
})
