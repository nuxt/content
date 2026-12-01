import { createNuxtContent } from '@nuxt/content/server'
import fs from 'comark-content/sources/fs'
import { dirs } from '#layer/dirs'

export const content = createNuxtContent({
  mode: 'server-only',
  source: fs(import.meta.dev ? dirs.dev : dirs.build, { cwd: import.meta.rootDir }),
})
