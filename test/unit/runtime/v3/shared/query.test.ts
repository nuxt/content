import { describe, expect, it, vi } from 'vitest'
import type { ComarkContent, ContentFile, ContentListFile } from 'comark-content'
import { sourceQueryBuilder, type Fetcher } from 'comark-content/database/utils/query'
import { withFullFiles } from '../../../../../src/runtime/v3/shared/query'

const file = {
  path: '/about',
  data: { title: 'About', sitemap: false, modifiedAt: '2026-10-01', key: 'frontmatter-key' },
  meta: {
    key: 'content/about.md',
    source: 'content',
    stem: 'about',
    extension: '.md',
    kind: 'document',
    type: 'text/markdown',
    partial: false,
  },
  nodes: [],
} as unknown as ContentFile

const content = { get: async () => file } as unknown as Pick<ComarkContent, 'get'>
const query = () => withFullFiles(content, sourceQueryBuilder('content', async () => [file as ContentListFile]))

describe('withFullFiles', () => {
  it('translates v3 fields throughout nested filter groups', async () => {
    const fetch = vi.fn<Fetcher<ContentListFile>>().mockResolvedValue([])
    await withFullFiles(content, sourceQueryBuilder('content', fetch))
      .andWhere(g => g.where('title', '=', 'About').orWhere(sub => sub.where('id', '=', 'content/about.md')))
      .orWhere(g => g.where('stem', '=', 'about').andWhere(sub => sub.where('data.draft', '=', false).where('extension', '=', '.md')))
      .all()

    expect(fetch.mock.calls[0]![0].conditions).toMatchObject([
      { conjunction: 'AND', conditions: [
        { field: 'data.title', value: 'About' },
        { conjunction: 'OR', conditions: [{ field: 'meta.key' }] },
      ] },
      { conjunction: 'OR', conditions: [
        { field: 'meta.stem' },
        { conjunction: 'AND', conditions: [{ field: 'data.draft', value: false }, { field: 'meta.extension' }] },
      ] },
    ])
  })

  it.each([
    [undefined, '*', false],
    ['*', '*', false],
    ['title', 'data.title', true],
    ['id', 'meta.key', false],
    ['path', 'path', false],
    ['data.seo.title', 'data.seo.title', true],
  ] as const)('counts %s using the indexed column', async (field, column, distinct) => {
    const fetch = vi.fn<Fetcher<ContentListFile>>().mockResolvedValue([])
    await withFullFiles(content, sourceQueryBuilder('content', fetch)).count(field, distinct)
    expect(fetch.mock.calls[0]![0].count).toEqual({ field: column, distinct })
  })

  it('exposes frontmatter under meta like v3', async () => {
    const doc = await query().first()

    expect(doc?.meta.sitemap).toBe(false)
    expect(doc?.meta.modifiedAt).toBe('2026-10-01')
    // Still flat for v4-style access.
    expect(doc?.sitemap).toBe(false)
  })

  it('keeps the file meta when frontmatter collides with it', async () => {
    const doc = await query().first()

    expect(doc?.meta.key).toBe('content/about.md')
    expect(doc?.id).toBe('content/about.md')
  })
})
