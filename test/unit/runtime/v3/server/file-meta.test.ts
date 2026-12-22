import { expect, it } from 'vitest'
import { createContent } from 'comark-content'
import titleDescription from 'comark/plugins/title-description'
import sqlite from 'comark-content/database/sqlite-node'
import sqlQuery from 'comark-content/plugins/sql-query'
import fileMeta from '../../../../../src/runtime/v3/server/file-meta'
import { collectionNavigation, collectionSearchSections } from '../../../../../src/runtime/v3/shared/collection'

it('indexes filename titles for search and keeps navigation overrides local to each page', async () => {
  const files: Record<string, string> = {
    '1.getting-started.md': 'Some text.',
    'install.md': '# Installation',
    'api.md': '---\ntitle: API reference\nnavigation:\n  title: Reference\n---\n# API',
  }
  const getItem = (key: string) => files[key]!
  const content = createContent('docs' as string, {
    source: { keys: () => Object.keys(files), getItem, getItemRaw: getItem },
    markdown: { plugins: [titleDescription()] },
    plugins: [fileMeta(), sqlQuery({ database: sqlite() })],
  })
  const rows = await content.query('docs').all()
  expect(rows.map(row => row.data.title).sort()).toEqual(['API reference', 'Getting Started', 'Installation'])
  const sections = await collectionSearchSections(content, rows)
  expect(sections.find(section => section.id === '/getting-started')?.title).toBe('Getting Started')
  const tree = await collectionNavigation(content, 'docs', rows)
  expect(tree.map(item => item.title).sort()).toEqual(['Getting Started', 'Installation', 'Reference'])
})
