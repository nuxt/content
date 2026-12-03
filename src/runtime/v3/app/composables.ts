import { ref, toValue, watch } from 'vue'
import type { MaybeRefOrGetter } from 'vue'
import type { ContentRegistry, SourceData, NavigationItem, ContentListFile, QueryRow, SearchOptions, SearchResult } from 'comark-content'
import type { SourceQueryBuilder } from 'comark-content/database/utils/query'
import { isHub } from '../../shared/instances'
import { chainablePromise, collectionItemSurroundings, collectionNavigation, collectionSearchSections, type ChainablePromise, type FullQueryBuilderFor, type QueryBuilderFor, type QueryableContent } from '../shared/collection'
import { withFullFiles, type FullFileQueryBuilder } from '../shared/query'
import type { SurroundOptions } from '../shared/surround'
import type { GenerateSearchSectionsOptions, Section } from '../shared/search'
import { content } from '#imports'

type SearchableContent = QueryableContent & {
  // Instance API: search(query, opts). Hub API: search(query, opts & { instances }).
  // Internal FTS surface also supports searchAcross(sources, query, opts).
  search: ((query: string, opts?: SearchOptions) => Promise<SearchResult[]>)
    & ((sources: string[], query: string, opts?: SearchOptions) => Promise<SearchResult[]>)
  __fts__?: {
    searchAcross: (sources: string[], query: string, opts?: SearchOptions) => Promise<SearchResult[]>
  }
}
// The full-text-search plugin's hub method, which the default `ContentHub` type doesn't include.
type HubSearch = {
  search: (query: string, opts?: SearchOptions & { instances?: string[] }) => Promise<SearchResult[]>
}

function asQueryable(): QueryableContent {
  return content as unknown as QueryableContent
}

function chain<K extends keyof ContentRegistry, Result>(collection: K, fn: (qb: QueryBuilderFor<K>) => Promise<Result>) {
  return chainablePromise(asQueryable().query(collection as string) as QueryBuilderFor<K>, fn)
}

export function queryCollection<K extends keyof ContentRegistry>(source: K): FullQueryBuilderFor<K>
export function queryCollection(source: string): FullFileQueryBuilder<QueryRow, ContentListFile>
export function queryCollection(source: keyof ContentRegistry | string) {
  return withFullFiles(asQueryable(), asQueryable().query(source as string) as SourceQueryBuilder<QueryRow, ContentListFile>)
}

export function queryCollectionNavigation<K extends keyof ContentRegistry>(
  collection: K,
  fields?: Array<keyof SourceData<K>>,
): ChainablePromise<K, NavigationItem[]> {
  return chain(collection, async qb => collectionNavigation(asQueryable(), collection as string, await qb.all(), fields as string[] | undefined))
}

export function queryCollectionItemSurroundings<K extends keyof ContentRegistry>(
  collection: K,
  path: string,
  opts?: SurroundOptions,
): ChainablePromise<K, (NavigationItem | null)[]> {
  return chain(collection, async qb => collectionItemSurroundings(asQueryable(), collection as string, await qb.all(), path, opts))
}

export function queryCollectionSearchSections<K extends keyof ContentRegistry, const F extends keyof SourceData<K>>(
  collection: K,
  opts: Omit<GenerateSearchSectionsOptions, 'extraFields'> & { extraFields: F[] },
): ChainablePromise<K, Array<Section & Pick<SourceData<K>, F>>>
export function queryCollectionSearchSections<K extends keyof ContentRegistry>(
  collection: K,
  opts?: GenerateSearchSectionsOptions,
): ChainablePromise<K, Section[]>
export function queryCollectionSearchSections<K extends keyof ContentRegistry>(
  collection: K,
  opts?: GenerateSearchSectionsOptions,
) {
  return chain(collection, async qb => collectionSearchSections(asQueryable(), await qb.all(), opts))
}

export function useSearchCollection<T extends keyof ContentRegistry>(
  collection: MaybeRefOrGetter<T | T[]>,
  opts?: GenerateSearchSectionsOptions & { immediate?: boolean },
) {
  // Only `immediate` is consumed here: with the comark FTS engine, indexing
  // (ignoredTags/minHeading/… ) happens inside the plugin at index time, so the
  // remaining `GenerateSearchSectionsOptions` are kept for v3 API parity only.
  const { immediate = true } = opts || {}
  const status = ref<'idle' | 'loading' | 'ready' | 'error'>(immediate ? 'loading' : 'idle')

  let initPromise: Promise<void> | undefined
  let indexedFor: string[] = []

  function resolveCollections() {
    const value = toValue(collection)
    return (Array.isArray(value) ? value : [value]).map(String)
  }

  async function searchAcross(collections: string[], query: string, searchOpts?: SearchOptions) {
    const searchable = content as unknown as SearchableContent
    if (searchable.__fts__?.searchAcross) {
      return searchable.__fts__.searchAcross(collections, query, searchOpts)
    }
    // Hub search takes (query, { instances }).
    if (isHub(searchable)) {
      return (searchable as unknown as HubSearch).search(query, { ...searchOpts, instances: collections })
    }
    // Single-instance search takes (query, opts) only.
    return searchable.search(query, searchOpts)
  }

  async function init() {
    const collections = resolveCollections()
    if (!collections.length) {
      return initPromise
    }

    const alreadyIndexed = collections.length === indexedFor.length
      && collections.every(c => indexedFor.includes(c))
    if (alreadyIndexed && initPromise) {
      return initPromise
    }

    status.value = 'loading'
    // An empty query warms the index without returning hits.
    initPromise = searchAcross(collections, '')
      .then(() => {
        indexedFor = collections
        status.value = 'ready'
      })
      .catch((err) => {
        status.value = 'error'
        throw err
      })
    return initPromise
  }

  if (import.meta.client) {
    watch(() => toValue(collection), () => init(), { immediate })
  }

  async function search(query: string, searchOpts?: SearchOptions): Promise<SearchResult[]> {
    if (status.value !== 'ready') {
      await init()
    }
    return searchAcross(resolveCollections(), query, searchOpts)
  }

  return { status, search, init }
}
