import json from 'comark-content/plugins/json'
import yaml from 'comark-content/plugins/yaml'
import { createNuxtContent } from '../../server/content'
import { createContentConfigSources } from '../config/sources'

// Used when the project has a Nuxt Content v3 `content.config.ts` (and no
// `server/content.ts`): every collection becomes a named source on a content hub,
// so `queryCollection('<collection>')` keeps working.
// The configs of every layer are evaluated by the module at build time and
// merged (lowest priority first), so a collection redefined by a higher-priority
// layer (or the project) replaces the inherited one.
export const content = createNuxtContent({
  sources: createContentConfigSources(import.meta.content.collections),
  // v3 parses YAML and JSON files too (`.navigation.yml`, `data` collections).
  plugins: [yaml(), json()],
})
