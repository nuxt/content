import { describe, it, expect, vi, beforeEach } from 'vitest'
import { collectionQueryBuilder } from '../../src/runtime/internal/query'

// Mock tables from manifest
vi.mock('#content/manifest', () => ({
  tables: {
    articles: '_articles',
  },
}))

// Mock fetch function
const mockFetch = vi.fn().mockResolvedValue(Promise.resolve([{}]))
const mockCollection = 'articles' as never

describe('collectionQueryBuilder', () => {
  beforeEach(() => {
    mockFetch.mockClear()
  })

  it('builds a simple select query', async () => {
    const query = collectionQueryBuilder(mockCollection, mockFetch)
    await query.all()

    expect(mockFetch).toHaveBeenCalledWith('articles', 'SELECT * FROM _articles ORDER BY stem ASC')
  })

  it('builds query with where clause', async () => {
    const query = collectionQueryBuilder(mockCollection, mockFetch)
    await query.where('title', '=', 'Test Article').all()

    expect(mockFetch).toHaveBeenCalledWith(
      'articles',
      'SELECT * FROM _articles WHERE ("title" = \'Test Article\') ORDER BY stem ASC',
    )
  })

  it('builds query with multiple where clauses', async () => {
    const query = collectionQueryBuilder(mockCollection, mockFetch)
    await query
      .where('title', '=', 'Test Article')
      .where('published', '=', true)
      .all()

    expect(mockFetch).toHaveBeenCalledWith(
      'articles',
      'SELECT * FROM _articles WHERE ("title" = \'Test Article\') AND ("published" = \'1\') ORDER BY stem ASC',
    )
  })

  describe.each(['andWhere', 'orWhere'] as const)('empty %s groups', (method) => {
    it.each([
      ['all', 'SELECT * FROM _articles ORDER BY stem ASC'],
      ['first', 'SELECT * FROM _articles ORDER BY stem ASC LIMIT 1'],
      ['count', 'SELECT COUNT(*) as count FROM _articles ORDER BY stem ASC'],
    ] as const)('omits WHERE for %s()', async (action, sql) => {
      const query = collectionQueryBuilder(mockCollection, mockFetch)
      await query[method](group => group)[action]()

      expect(mockFetch).toHaveBeenCalledWith('articles', sql)
    })

    it('ignores empty groups before, between and after conditions', async () => {
      const query = collectionQueryBuilder(mockCollection, mockFetch)
      query[method](group => group)
      query.where('title', '=', 'Test Article')
      query[method](group => group)
      query.where('published', '=', true)
      await query[method](group => group).all()

      expect(mockFetch).toHaveBeenCalledWith(
        'articles',
        'SELECT * FROM _articles WHERE ("title" = \'Test Article\') AND ("published" = \'1\') ORDER BY stem ASC',
      )
    })
  })

  it.each([
    ['andWhere', 'orWhere', 'AND'],
    ['orWhere', 'andWhere', 'OR'],
  ] as const)('preserves %s conditions around empty %s groups', async (outer, inner, operator) => {
    const query = collectionQueryBuilder(mockCollection, mockFetch)
    await query[outer]((group) => {
      group[inner](subgroup => subgroup)
      group.where('published', '=', true)
      group[inner](subgroup => subgroup)
      group.where('category', '=', 'tech')
      return group[inner](subgroup => subgroup)
    }).all()

    expect(mockFetch).toHaveBeenCalledWith(
      'articles',
      `SELECT * FROM _articles WHERE ("published" = '1' ${operator} "category" = 'tech') ORDER BY stem ASC`,
    )
  })

  it('omits groups containing only nested empty groups', async () => {
    const query = collectionQueryBuilder(mockCollection, mockFetch)
    await query.andWhere(group => group.orWhere(inner => inner.andWhere(deep => deep))).all()

    expect(mockFetch).toHaveBeenCalledWith('articles', 'SELECT * FROM _articles ORDER BY stem ASC')
  })

  it('ignores an orWhere group when no filters are selected', async () => {
    const categories: string[] = []
    const query = collectionQueryBuilder(mockCollection, mockFetch)
    await query.where('published', '=', true).orWhere((group) => {
      for (const category of categories) {
        group.where('category', '=', category)
      }
      return group
    }).all()

    expect(mockFetch).toHaveBeenCalledWith('articles', 'SELECT * FROM _articles WHERE ("published" = \'1\') ORDER BY stem ASC')
  })

  it('builds query with IN operator', async () => {
    const query = collectionQueryBuilder(mockCollection, mockFetch)
    await query
      .where('category', 'IN', ['news', 'tech'])
      .all()

    expect(mockFetch).toHaveBeenCalledWith(
      'articles',
      'SELECT * FROM _articles WHERE ("category" IN (\'news\', \'tech\')) ORDER BY stem ASC',
    )
  })

  it('builds query with BETWEEN operator', async () => {
    const query = collectionQueryBuilder(mockCollection, mockFetch)
    await query
      .where('date', 'BETWEEN', ['2023-01-01', '2023-12-31'])
      .all()

    expect(mockFetch).toHaveBeenCalledWith(
      'articles',
      'SELECT * FROM _articles WHERE ("date" BETWEEN \'2023-01-01\' AND \'2023-12-31\') ORDER BY stem ASC',
    )
  })

  it('builds query with selected fields', async () => {
    const query = collectionQueryBuilder(mockCollection, mockFetch)
    await query
      .select('title', 'date', 'author')
      .all()

    expect(mockFetch).toHaveBeenCalledWith(
      'articles',
      'SELECT "title", "date", "author" FROM _articles ORDER BY stem ASC',
    )
  })

  it('builds query with order by', async () => {
    const query = collectionQueryBuilder(mockCollection, mockFetch)
    await query
      .order('date', 'DESC')
      .all()

    expect(mockFetch).toHaveBeenCalledWith(
      'articles',
      'SELECT * FROM _articles ORDER BY "date" DESC',
    )
  })

  it('builds query with limit without skip', async () => {
    const query = collectionQueryBuilder(mockCollection, mockFetch)
    await query
      .limit(5)
      .all()

    expect(mockFetch).toHaveBeenCalledWith(
      'articles',
      'SELECT * FROM _articles ORDER BY stem ASC LIMIT 5',
    )
  })

  it('builds query with limit and offset', async () => {
    const query = collectionQueryBuilder(mockCollection, mockFetch)
    await query
      .limit(10)
      .skip(20)
      .all()

    expect(mockFetch).toHaveBeenCalledWith(
      'articles',
      'SELECT * FROM _articles ORDER BY stem ASC LIMIT 10 OFFSET 20',
    )
  })

  it('builds query with first()', async () => {
    const query = collectionQueryBuilder(mockCollection, mockFetch)
    await query.first()

    expect(mockFetch).toHaveBeenCalledWith(
      'articles',
      'SELECT * FROM _articles ORDER BY stem ASC LIMIT 1',
    )
  })

  it('builds count query', async () => {
    const query = collectionQueryBuilder(mockCollection, mockFetch)
    await query.count()

    expect(mockFetch).toHaveBeenCalledWith(
      'articles',
      'SELECT COUNT(*) as count FROM _articles ORDER BY stem ASC',
    )
  })

  it('builds distinct count query', async () => {
    const query = collectionQueryBuilder(mockCollection, mockFetch)
    await query.count('author', true)

    expect(mockFetch).toHaveBeenCalledWith(
      'articles',
      'SELECT COUNT(DISTINCT author) as count FROM _articles ORDER BY stem ASC',
    )
  })

  it('builds query with complex where conditions using andWhere', async () => {
    const query = collectionQueryBuilder(mockCollection, mockFetch)
    await query
      .where('published', '=', true)
      .andWhere(group => group
        .where('category', '=', 'tech')
        .orWhere(subgroup => subgroup
          .where('tags', 'LIKE', '%javascript%')
          .where('tags', 'LIKE', '%typescript%'),
        ),
      )
      .all()

    expect(mockFetch).toHaveBeenCalledWith(
      'articles',
      'SELECT * FROM _articles WHERE ("published" = \'1\') AND ("category" = \'tech\' AND ("tags" LIKE \'%javascript%\' OR "tags" LIKE \'%typescript%\')) ORDER BY stem ASC',
    )
  })

  it('builds query with path', async () => {
    const query = collectionQueryBuilder('articles' as never, mockFetch)
    await query
      .path('/blog/my-article')
      .all()

    expect(mockFetch).toHaveBeenCalledWith(
      'articles',
      'SELECT * FROM _articles WHERE ("path" = \'/blog/my-article\') ORDER BY stem ASC',
    )
  })

  it('ignores trailing slash in path', async () => {
    const query = collectionQueryBuilder('articles' as never, mockFetch)
    await query
      .path('/foo/bar/')
      .all()

    expect(mockFetch).toHaveBeenCalledWith(
      'articles',
      'SELECT * FROM _articles WHERE ("path" = \'/foo/bar\') ORDER BY stem ASC',
    )
  })

  it('keeps root path', async () => {
    const query = collectionQueryBuilder('articles' as never, mockFetch)
    await query
      .path('/')
      .all()

    expect(mockFetch).toHaveBeenCalledWith(
      'articles',
      'SELECT * FROM _articles WHERE ("path" = \'/\') ORDER BY stem ASC',
    )
  })
})
