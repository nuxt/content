import sqlQuery from 'comark-content/plugins/sql-query'
import sqliteFullTextSearch from 'comark-content/plugins/sqlite-full-text-search'
import sqliteWasm from 'comark-content/database/sqlite-wasm'
import type { ContentPlugin } from 'comark-content'

export function v3WasmPlugins(): ContentPlugin<any>[] {
  const database = sqliteWasm()
  return [
    sqlQuery({ database }),
    sqliteFullTextSearch({ database }),
  ]
}
