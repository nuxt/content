import { createNuxtContent, createNuxtContentHub } from '@nuxt/content/server'
import fs from 'comark-content/sources/fs'

export const content = createNuxtContentHub([
  createNuxtContent({ name: 'docs', source: fs('content/docs', { cwd: import.meta.rootDir, prefix: '/docs' }) }),
  createNuxtContent({ name: 'blog', source: fs('content/blog', { cwd: import.meta.rootDir, prefix: '/blog' }) }),
])
