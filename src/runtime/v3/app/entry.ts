import type { ContentClient } from 'comark-content/client'
import { createContentClient } from 'comark-content/client'
import type { CacheArtifact, Manifest } from 'comark-content'
import { readArtifact } from 'comark-content'
import sqliteWasm from 'comark-content/database/sqlite-wasm'
import sqlQuery from 'comark-content/plugins/sql-query'
import sqlQueryClient from 'comark-content/plugins/sql-query/client'
import sqliteFullTextSearch from 'comark-content/plugins/sqlite-full-text-search'
import sqliteFullTextSearchClient from 'comark-content/plugins/sqlite-full-text-search/client'
// Imported explicitly: Nuxt doesn't auto-import into `node_modules`, and a bare `$fetch`
// global isn't defined yet when this module's top-level `await` runs.
import { $fetch } from '#imports'
import { createContentFromSnapshot } from '../../app/content'
import { CONTENT_BASE_PATH } from '../../shared/constants'

// As in v3, the browser queries its own instances, hydrated from the prerendered snapshots.
// Everything is imported statically: a dynamic import deadlocks the client's top-level `await` on Nuxt 4.7.
async function createContent(): Promise<ContentClient> {
  if (import.meta.server) {
    return createContentClient({
      basePath: CONTENT_BASE_PATH,
      fetch: $fetch,
      plugins: [sqlQueryClient(), sqliteFullTextSearchClient()],
    })
  }

  const artifact = await $fetch<CacheArtifact | Manifest>(`${CONTENT_BASE_PATH}/manifest.json`)
  const manifest = isCacheArtifact(artifact)
    ? await readArtifact<Manifest>(artifact)
    : artifact as Manifest
  // One database for every instance, so a search across collections ranks as one index.
  const database = sqliteWasm()
  return createContentFromSnapshot(manifest.sources?.length ? manifest.sources : ['default'], [sqlQuery({ database }), sqliteFullTextSearch({ database })])
}

function isCacheArtifact(value: unknown): value is CacheArtifact {
  return !!value && typeof value === 'object' && 'checksum' in value && 'data' in value
}

export const content = await createContent()
