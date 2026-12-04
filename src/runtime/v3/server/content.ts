import { createNuxtContent as createContent } from '../../server/content'
import { serverPlugins } from './content-plugins'

export type { ContentSurface } from '../../shared/instances'
export { lastCommit, resolveLiveContent, revalidateLiveContent, type ContentRevalidation, type LiveOptions, type LiveRef } from '../../server/content'

/**
 * `@nuxt/content/server` with `compatibilityVersion: 3`: `createNuxtContent()`, plus the plugins the `queryCollection*` composables need.
 * Every instance gets the same plugins, so one SQLite database: a search across collections ranks as one index.
 */
export function createNuxtContent(options: Parameters<typeof createContent>[0]) {
  return createContent({ ...options, plugins: [...(options.plugins ?? []), ...serverPlugins()] })
}
