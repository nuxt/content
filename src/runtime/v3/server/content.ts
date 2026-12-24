import type { AnyComarkContent, ContentHub, ContentSource } from 'comark-content'
import { createNuxtContent as createContent, createNuxtContentHub } from '../../server/content'
import { serverPlugins } from './content-plugins'

export { createNuxtContentHub }
export { createRefRegistry } from 'comark-content/server'
export type { RefRegistryOptions } from 'comark-content/server'
export type { ContentSurface } from '../../shared/instances'

type SingleSource = Parameters<typeof createContent>[0]
type MultipleSources = Omit<SingleSource, 'source' | 'name'> & { sources: Record<string, ContentSource> }

// The `sources` overload comes first: the runtime returns a hub whenever it's set.
/**
 * `@nuxt/content/server` with `compatibilityVersion: 3`: `createNuxtContent()`, plus the plugins the `queryCollection*` composables need.
 * Every instance gets the same plugins, so one SQLite database: a search across collections ranks as one index.
 */
export function createNuxtContent(options: MultipleSources): ContentHub<AnyComarkContent[]>
export function createNuxtContent(options: SingleSource & { sources?: never }): AnyComarkContent
export function createNuxtContent(options: SingleSource | MultipleSources): AnyComarkContent | ContentHub<AnyComarkContent[]>
export function createNuxtContent(options: SingleSource | MultipleSources) {
  const plugins = [...(options.plugins ?? []), ...serverPlugins()]
  if (!('sources' in options)) return createContent({ ...options, plugins })

  const { sources, ...shared } = options
  return createNuxtContentHub(Object.entries(sources).map(([name, source]) =>
    createContent({ ...shared, name, source, plugins }),
  ))
}
