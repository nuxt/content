import type { NuxtRequestEvent, RequestEvent } from 'nuxt/server'
import type { ContentRegistry, SourceData, NavigationItem, ContentListFile, QueryRow } from 'comark-content'
import { sourceQueryBuilder, type SourceQueryBuilder } from 'comark-content/database/utils/query'
import { isHub } from '../../shared/instances'
import { chainablePromise, collectionItemSurroundings, collectionNavigation, collectionSearchSections, type ChainablePromise, type FullQueryBuilderFor, type QueryBuilderFor, type QueryableContent } from '../shared/collection'
import { withFullFiles, type FullFileQueryBuilder } from '../shared/query'
import type { SurroundOptions } from '../shared/surround'
import type { GenerateSearchSectionsOptions, Section } from '../shared/search'
// Not `#imports`: with only type imports of `nuxt/server`, Nuxt 5 would apply its Nitro v2 compatibility layer to this file.
import { content } from '#content/server'

/**
 * The event is unused, so accept both the portable `nuxt/server` event and the
 * runtime's own (an h3 `H3Event` from auto-imported `defineEventHandler`).
 */
type ServerEvent = RequestEvent | NuxtRequestEvent

function asQueryable(): QueryableContent {
  return content as QueryableContent
}

/**
 * A query against an unknown collection resolves to nothing (`all()` → `[]`,
 * `first()` → `null`, `count()` → `0`) like v3, instead of throwing: the hub's
 * `from()` throws synchronously, which escapes callers' `.catch()` / `Promise.all`.
 */
function resolveQuery(source: string) {
  const instance = asQueryable()
  const known = isHub(instance) ? instance.names.includes(source) : instance.name === source
  return known ? instance.query(source) : sourceQueryBuilder(source, async () => [])
}

function chain<K extends keyof ContentRegistry, Result>(collection: K, fn: (qb: QueryBuilderFor<K>) => Promise<Result>) {
  return chainablePromise(resolveQuery(collection as string) as QueryBuilderFor<K>, fn)
}

/**
 * The server `content` is a module-level singleton, so the `event` argument is not
 * required to run a query. It is kept as the first parameter to match the
 * Nuxt Content v3 server API (`queryCollection(event, collection)`), keeping
 * user code that threads the request event source-compatible.
 */
export function queryCollection<K extends keyof ContentRegistry>(event: ServerEvent, source: K): FullQueryBuilderFor<K>
export function queryCollection(event: ServerEvent, source: string): FullFileQueryBuilder<QueryRow, ContentListFile>
export function queryCollection(_event: ServerEvent, source: keyof ContentRegistry | string) {
  return withFullFiles(asQueryable(), resolveQuery(source as string) as SourceQueryBuilder<QueryRow, ContentListFile>)
}

export function queryCollectionNavigation<K extends keyof ContentRegistry>(
  event: ServerEvent,
  collection: K,
  fields?: Array<keyof SourceData<K>>,
): ChainablePromise<K, NavigationItem[]> {
  return chain(collection, async qb => collectionNavigation(asQueryable(), collection as string, await qb.all(), fields as string[] | undefined))
}

export function queryCollectionItemSurroundings<K extends keyof ContentRegistry>(
  event: ServerEvent,
  collection: K,
  path: string,
  opts?: SurroundOptions,
): ChainablePromise<K, (NavigationItem | null)[]> {
  return chain(collection, async qb => collectionItemSurroundings(asQueryable(), collection as string, await qb.all(), path, opts))
}

export function queryCollectionSearchSections<K extends keyof ContentRegistry, const F extends keyof SourceData<K>>(
  event: ServerEvent,
  collection: K,
  opts: Omit<GenerateSearchSectionsOptions, 'extraFields'> & { extraFields: F[] },
): ChainablePromise<K, Array<Section & Pick<SourceData<K>, F>>>
export function queryCollectionSearchSections<K extends keyof ContentRegistry>(
  event: ServerEvent,
  collection: K,
  opts?: GenerateSearchSectionsOptions,
): ChainablePromise<K, Section[]>
export function queryCollectionSearchSections<K extends keyof ContentRegistry>(
  event: ServerEvent,
  collection: K,
  opts?: GenerateSearchSectionsOptions,
) {
  return chain(collection, async qb => collectionSearchSections(asQueryable(), await qb.all(), opts))
}
