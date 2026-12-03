import { generateNavigation } from 'comark-content/utils'
import type { ComarkContent, ContentFile, ContentHub, ContentListFile, ContentRegistry, RegistryRow, SourceData } from 'comark-content'
import type { QueryField, QueryGroupFunction, SQLOperator, SourceQueryBuilder } from 'comark-content/database/utils/query'
import type { SqlQueryMethods } from 'comark-content/plugins/sql-query'
import { applyExtraFields, navigationItems } from './navigation'
import type { FullFileQueryBuilder } from './query'
import { generateSearchSections, type GenerateSearchSectionsOptions, type Section } from './search'
import { generateItemSurround, type SurroundOptions } from './surround'

/** A `content` with the `sql-query` plugin, on the server or in the app. */
export type QueryableContent = (ComarkContent | ContentHub) & {
  query: SqlQueryMethods['query']
  get: ComarkContent['get']
  list?: (sources?: string | string[]) => Promise<ContentListFile[]>
}
export type QueryBuilderFor<K extends keyof ContentRegistry> = SourceQueryBuilder<RegistryRow<K>, ContentListFile<SourceData<K>>>
export type FullQueryBuilderFor<K extends keyof ContentRegistry> = FullFileQueryBuilder<RegistryRow<K>, ContentListFile<SourceData<K>>>

export async function collectionNavigation(content: QueryableContent, collection: string, rows: ContentListFile[], fields?: string[]) {
  const list = await navigationItems(content, collection, rows)
  return applyExtraFields(await generateNavigation(list), list, fields)
}

export async function collectionItemSurroundings(content: QueryableContent, collection: string, rows: ContentListFile[], path: string, opts?: SurroundOptions) {
  const list = await navigationItems(content, collection, rows)
  return generateItemSurround(await generateNavigation(list), path, opts)
}

export async function collectionSearchSections(content: QueryableContent, rows: ContentListFile[], opts?: GenerateSearchSectionsOptions): Promise<Array<Section & Record<string, unknown>>> {
  const files = await Promise.all(rows.map(item => content.get(item.path)))
  return generateSearchSections(files.filter((doc): doc is ContentFile => Boolean(doc)), opts)
}

export interface ChainablePromise<K extends keyof ContentRegistry, R> extends Promise<R> {
  where(field: QueryField<RegistryRow<K>>, operator: SQLOperator, value?: unknown): ChainablePromise<K, R>
  andWhere(groupFactory: QueryGroupFunction<RegistryRow<K>>): ChainablePromise<K, R>
  orWhere(groupFactory: QueryGroupFunction<RegistryRow<K>>): ChainablePromise<K, R>
  order(field: QueryField<RegistryRow<K>>, direction: 'ASC' | 'DESC'): ChainablePromise<K, R>
}

/**
 * A promise of `fn`'s result that can still be filtered and ordered before it is awaited.
 * Navigation, surroundings and search only need the lightweight rows, so they take the raw query builder, not the body-hydrating `queryCollection`.
 */
export function chainablePromise<K extends keyof ContentRegistry, Result>(
  queryBuilder: QueryBuilderFor<K>,
  fn: (qb: QueryBuilderFor<K>) => Promise<Result>,
) {
  const chainable: ChainablePromise<K, Result> = {
    where(field, operator, value) {
      queryBuilder.where(field, operator, value)
      return chainable
    },
    andWhere(groupFactory) {
      queryBuilder.andWhere(groupFactory)
      return chainable
    },
    orWhere(groupFactory) {
      queryBuilder.orWhere(groupFactory)
      return chainable
    },
    order(field, direction) {
      queryBuilder.order(field, direction)
      return chainable
    },
    then(onfulfilled, onrejected) {
      return fn(queryBuilder).then(onfulfilled, onrejected)
    },
    catch(onrejected) {
      return this.then(undefined, onrejected)
    },
    finally(onfinally) {
      return this.then(undefined, undefined).finally(onfinally)
    },
    get [Symbol.toStringTag]() {
      return 'Promise'
    },
  }

  return chainable
}
