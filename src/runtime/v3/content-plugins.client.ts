import sqlQueryClient from 'comark-content/plugins/sql-query/client'
import sqliteFullTextSearchClient from 'comark-content/plugins/sqlite-full-text-search/client'
import type { ContentClientPlugin } from 'comark-content/client'

export function v3ClientPlugins(): ContentClientPlugin<any>[] {
  return [
    sqlQueryClient(),
    sqliteFullTextSearchClient(),
  ]
}
