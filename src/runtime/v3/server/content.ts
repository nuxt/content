import type { ContentSource } from 'comark-content'
import { createNuxtContent as createContent, createNuxtContentHub, createRefRegistry } from '../../server/content'
import { serverPlugins } from './content-plugins'

export { createNuxtContentHub, createRefRegistry }
export type { RefRegistryOptions } from '../../server/content'
export type { ContentSurface } from '../../shared/instances'

type SingleSource = Parameters<typeof createContent>[0]
type MultipleSources = Omit<SingleSource, 'source' | 'name'> & { sources: Record<string, ContentSource> }

/**
 * `@nuxt/content/server` with `compatibilityVersion: 3`: `createNuxtContent()`, plus the plugins the `queryCollection*` composables need.
 * Every instance gets the same plugins, so one SQLite database: a search across collections ranks as one index.
 */
export function createNuxtContent(options: SingleSource | MultipleSources) {
  const plugins = [...(options.plugins ?? []), ...serverPlugins()]
  if (!('sources' in options)) return createContent({ ...options, plugins })

  const { sources, ...shared } = options
  return createNuxtContentHub(Object.entries(sources).map(([name, source]) =>
    createContent({ ...shared, name, source, plugins }),
  ))
}
