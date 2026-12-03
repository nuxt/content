import fs from 'comark-content/sources/fs'
import json from 'comark-content/plugins/json'
import media from 'comark-content/plugins/media'
import yaml from 'comark-content/plugins/yaml'
import { createNuxtContent } from '../content'

// Without a `content.config.ts`, v3 read `content/` as the `content` collection, YAML and JSON files included.
export const content = createNuxtContent({
  name: 'content',
  source: fs('content', { cwd: import.meta.rootDir }),
  plugins: [media(), yaml(), json()],
})
