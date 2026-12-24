import { defineContentPlugin } from 'comark-content'
import { titleFromStem } from '../shared/navigation'
import type { CollectionSource } from '../config/sources'
import { expandFrontmatter } from './frontmatter'

/**
 * Rewrite `meta.stem` and `meta.extension` to v3's values when a file is parsed.
 *
 * - `stem`: v3 kept the collection prefix (`en/1.guide/2.page`), Comark measures it from the source folder.
 * - `extension`: v3 stored `md`, Comark stores `.md`.
 *
 * Also sets `meta.collectionType` to the collection's v3 `type`. Every collection is its own
 * instance, so this is what tells a `data` collection's Markdown apart from a page.
 *
 * `file:parsed` never runs on `update()` replays or snapshot hydration, so files are rewritten once.
 */
export default defineContentPlugin(() => ({
  name: 'v3-file-meta',
  setup(content) {
    content.hooks.hook('file:parsed', ({ source, file }) => {
      if (!file) return
      const { stem, extension } = file.meta
      if (extension === '.md' || extension === '.markdown') {
        file.data = expandFrontmatter(file.data, file.nodes)
      }
      const { prefix = '', collectionType } = (source as CollectionSource | undefined) ?? {}
      // `prefix: '/'` (Docus' `docs` collection) adds nothing.
      file.meta.stem = [prefix.replace(/^\/+|\/+$/g, ''), stem].filter(Boolean).join('/')
      file.meta.extension = extension.replace(/^\./, '')
      // `stem` now holds the prefix, so drop `meta.prefix`: `generateNavigation` would cut it again from folder stems.
      delete file.meta.prefix
      if (collectionType) {
        file.meta.collectionType = collectionType
      }
      // Queries and search need the fallback before indexing.
      if (!file.data.title && file.meta.collectionType !== 'data' && (extension === '.md' || extension === '.markdown')) {
        file.data.title = titleFromStem(stem)
      }
    })
  },
}))
