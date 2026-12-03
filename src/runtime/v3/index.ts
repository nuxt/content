import type { Source } from 'comark-content'
import { resolveContentConfigCollections } from './config/evaluate'
import { createContentConfigSources } from './config/sources'

export type { ResolvedContentCollections } from './config/types'

/**
 * Read a Nuxt Content v3 `content.config.ts` and translate its collections into
 * Comark Content sources.
 *
 * v3 configs declare collections with `defineContentConfig`/`defineCollection`
 * and describe where documents live through each collection's `source` (a glob
 * string, a `{ include, exclude, prefix, cwd, repository }` object, or an array
 * of those). This maps every descriptor onto a Comark `Source` built from the
 * `fs`/`github` source factories; a collection that declares several descriptors
 * is combined into one via {@link mergeSources}, so the result is keyed by
 * collection name and can be handed straight to `contentHub()` (one instance
 * per collection) or used as the `sources` map of `createNuxtContent()`.
 *
 * Each source carries the descriptor's `prefix` and a `schema` derived from the
 * collection's `z` schema (as Comark's minimal JSON Schema). `page` collections
 * also gain v3's default meta fields (`title`, `description`, `seo`,
 * `navigation`). The schema drives generated types and query columns; runtime
 * document validation is left to the optional `schema-validation` plugin.
 *
 * A relative `configPath` is resolved against `options.cwd`, which may be a
 * directory path or a `file://` URL (e.g. `import.meta.url`); the project root
 * used for the default content directory is derived from the resolved config
 * location. Defaults to `process.cwd()`.
 *
 * Only this function is exported; the config is evaluated through a private
 * `@nuxt/content` shim so the file's `defineContentConfig`/`z` imports resolve
 * without pulling in (or re-exposing) the v3 package.
 */
export function readContentConfigSources(
  configPath: string,
  options: { cwd?: string | URL } = {},
): Record<string, Source> {
  return createContentConfigSources(resolveContentConfigCollections(configPath, options))
}
