import { describe, it, expect, vi, beforeEach } from 'vitest'
import { assertSafeQuery, MAX_LIKE_PATTERN_LENGTH, MAX_SQL_QUERY_LENGTH } from '../../src/runtime/internal/security'
import { collectionQueryBuilder } from '../../src/runtime/internal/query'

// Mock tables from manifest
vi.mock('#content/manifest', () => ({
  tables: {
    test: '_content_test',
    // collection built with a custom `tablePrefix`
    prefixed: '_preview_main_prefixed',
  },
  tablePrefix: '_content_',
}))
const mockFetch = vi.fn().mockResolvedValue(Promise.resolve([{}]))
const mockCollection = 'test' as never

describe('decompressSQLDump', () => {
  beforeEach(() => {
    mockFetch.mockClear()
  })

  const queries = {
    '': false,
    'SELECT * FROM sqlite_master': false,
    'INSERT INTO _test VALUES (\'abc\')': false,
    'CREATE TABLE _test (id TEXT PRIMARY KEY)': false,
    'select * from _content_test ORDER BY id DESC': false,
    ' SELECT * FROM _content_test ORDER BY id DESC': false,
    'SELECT * FROM _content_test ORDER BY id DESC ': false,
    'SELECT * FROM _content_test ORDER BY id DESC': true,
    'SELECT * FROM _content_test ORDER BY id ASC,stem DESC': false,
    'SELECT * FROM _content_test ORDER BY id ASC, stem DESC': true,
    'SELECT * FROM _content_test ORDER BY id ASC, publishedAt DESC': true,
    'SELECT "PublishedAt" FROM _content_test ORDER BY id ASC, PublishedAt DESC': true,
    // Digits are valid in quoted column names (schema fields such as `h1` or `publishedAt2`)
    'SELECT * FROM _content_test ORDER BY "field1" DESC': true,
    'SELECT * FROM _content_test ORDER BY id ASC, publishedAt2 DESC': true,
    'SELECT * FROM _content_test ORDER BY "a b" DESC': false,
    'SELECT * FROM _content_test ORDER BY id DESC -- comment is not allowed': false,
    'SELECT * FROM _content_test ORDER BY id DESC; SELECT * FROM _content_test ORDER BY id DESC': false,
    'SELECT * FROM _content_test ORDER BY id DESC LIMIT 10': true,
    'SELECT * FROM _content_test ORDER BY id DESC LIMIT 10 OFFSET 10': true,
    // Where clause should follow query builder syntax
    'SELECT * FROM _content_test WHERE id = 1 ORDER BY id DESC LIMIT 10 OFFSET 10': false,
    'SELECT * FROM _content_test WHERE (id = 1) ORDER BY id DESC LIMIT 10 OFFSET 10': false,
    // Builder always quotes values (`'1'`), never a bare number
    'SELECT * FROM _content_test WHERE ("id" = 1) ORDER BY id DESC LIMIT 10 OFFSET 10': false,
    'SELECT * FROM _content_test WHERE (id = \'");\'); select * from ((SELECT * FROM sqlite_master where 1 <> "") as t) ORDER BY type DESC': false,
    'SELECT "body" FROM _content_test ORDER BY body ASC': true,
    // Advanced
    'SELECT COUNT(*) UNION SELECT name /**/FROM sqlite_master-- FROM _content_test WHERE (1=1) ORDER BY id ASC': false,
    'SELECT * FROM _content_test WHERE (id /*\'*/IN (SELECT id FROM _content_test) /*\'*/) ORDER BY id ASC': false,
    'SELECT * FROM _content_test WHERE (1=\' \\\' OR id IN (SELECT id FROM _content_docs) OR 1!=\'\') ORDER BY id ASC': false,
    'SELECT "id", "id" FROM _content_docs WHERE (1=\' \\\') UNION SELECT tbl_name,tbl_name FROM sqlite_master-- \') ORDER BY id ASC': false,
    'SELECT "id" FROM _content_test WHERE (x=$\'$ OR x IN (SELECT BLAH) OR x=$\'$) ORDER BY id ASC': false,
    'SELECT COUNT(*) as c,(SELECT group_concat(name,\'|\') FROM sqlite_master WHERE type=\'table\') AS leak FROM _content_content ORDER BY stem ASC': false,
    // SQLite function calls in WHERE must be rejected
    'SELECT * FROM _content_test WHERE (length(hex(randomblob(100000000))) > 0) ORDER BY stem ASC LIMIT 1': false,
    'SELECT * FROM _content_test WHERE (zeroblob(500000000) IS NOT NULL) ORDER BY stem ASC LIMIT 1': false,
    'SELECT * FROM _content_test WHERE (hex(\'a\') = \'61\') ORDER BY stem ASC': false,
    'SELECT * FROM _content_test WHERE (abs(1) > 0) ORDER BY stem ASC': false,
    'SELECT * FROM _content_test WHERE ("id" = \'1\' AND length("id") > 0) ORDER BY stem ASC': false,
    // Quoted / bracketed function identifiers (SQLite treats these as calls)
    'SELECT * FROM _content_test WHERE ("abs"(1) > 0) ORDER BY stem ASC': false,
    'SELECT * FROM _content_test WHERE ([abs](1) > 0) ORDER BY stem ASC': false,
    'SELECT * FROM _content_test WHERE (`abs`(1) > 0) ORDER BY stem ASC': false,
    'SELECT * FROM _content_test WHERE ("randomblob"(100000000) IS NOT NULL) ORDER BY stem ASC': false,
    'SELECT * FROM _content_test WHERE ([randomblob](100000000) IS NOT NULL) ORDER BY stem ASC': false,
    'SELECT * FROM _content_test WHERE ("id" IN (abs(1))) ORDER BY stem ASC': false,
    'SELECT * FROM _content_test WHERE ("id" IN ("abs"(1))) ORDER BY stem ASC': false,
    // Escaped quotes must not hide trailing function calls from the scanner
    'SELECT * FROM _content_test WHERE ("id" = \'\'\'\' || randomblob(1)) ORDER BY stem ASC': false,
    'SELECT * FROM _content_test WHERE ("id" = \'\' || randomblob(1) || \'\') ORDER BY stem ASC': false,
    'SELECT * FROM _content_test WHERE ("x" = \'foo\'\'\' AND randomblob(1) IS NOT NULL AND "y" = \'\'\'bar\') ORDER BY stem ASC': false,
    // Apostrophes / -- inside identifier fences must not mask trailing calls
    'SELECT * FROM _content_test WHERE ("it\'s" = \'x\' OR randomblob(1) IS NOT NULL) ORDER BY stem ASC': false,
    'SELECT * FROM _content_test WHERE ("a--b" = \'x\' OR randomblob(1) IS NOT NULL) ORDER BY stem ASC': false,
    'SELECT * FROM _content_test WHERE (`it\'s` = \'x\' OR randomblob(1) IS NOT NULL) ORDER BY stem ASC': false,
    'SELECT * FROM _content_test WHERE (`a--b` = \'x\' OR randomblob(1) IS NOT NULL) ORDER BY stem ASC': false,
    'SELECT * FROM _content_test WHERE ([it\'s] = \'x\' OR randomblob(1) IS NOT NULL) ORDER BY stem ASC': false,
    'SELECT * FROM _content_test WHERE ([a--b] = \'x\' OR randomblob(1) IS NOT NULL) ORDER BY stem ASC': false,
    // Legitimate values with escaped quotes remain allowed
    'SELECT * FROM _content_test WHERE ("id" = \'it\'\'s\') ORDER BY stem ASC': true,
    'SELECT * FROM _content_test WHERE ("id" = \'\'\'\'\'\') ORDER BY stem ASC': true,
    // Legitimate IN / nested grouping parentheses remain allowed
    'SELECT * FROM _content_test WHERE ("id" IN (\'a\', \'b\')) ORDER BY stem ASC': true,
    'SELECT * FROM _content_test WHERE ("id" NOT IN (\'a\', \'b\')) ORDER BY stem ASC': true,
    'SELECT * FROM _content_test WHERE (("id" = \'1\') AND ("stem" = \'abc\')) ORDER BY stem ASC': true,
    'SELECT * FROM _content_test WHERE ("path" LIKE \'%foo%\') ORDER BY stem ASC': true,
    'SELECT * FROM _content_test WHERE ("x" BETWEEN \'1\' AND \'2\') ORDER BY stem ASC': true,
    'SELECT * FROM _content_test WHERE ("x" IS NULL) ORDER BY stem ASC': true,
    'SELECT * FROM _content_test WHERE ("x" IS NOT NULL) ORDER BY stem ASC': true,
    'SELECT * FROM _content_test WHERE ("x" NOT BETWEEN \'1\' AND \'2\') ORDER BY stem ASC': true,
    'SELECT * FROM _content_test WHERE ("x" NOT LIKE \'%a\') ORDER BY stem ASC': true,
    'SELECT * FROM _content_test WHERE ("x" >= \'1\' OR "x" <= \'2\' OR "x" <> \'3\' OR "x" > \'4\' OR "x" < \'5\') ORDER BY stem ASC': true,
    'SELECT * FROM _content_test WHERE ("id" IN ()) ORDER BY stem ASC': true,
    'SELECT * FROM _content_test WHERE ("id" = \'a -- b /* c */\') ORDER BY stem ASC': true,
    'SELECT * FROM _content_test WHERE ("id" = \'x\') AND (("a" = \'1\') OR ("b" IS NULL)) ORDER BY stem ASC': true,
    // `IN table_name` is an implicit subquery in SQLite (incl. eponymous pragma_* tables)
    'SELECT * FROM _content_test WHERE (\'ok\' IN pragma_integrity_check) ORDER BY stem ASC': false,
    'SELECT * FROM _content_test WHERE ((\'ok\' IN pragma_integrity_check) AND (\'ok\' IN pragma_integrity_check)) ORDER BY stem ASC': false,
    'SELECT * FROM _content_test WHERE ("id" IN pragma_integrity_check) ORDER BY stem ASC': false,
    'SELECT * FROM _content_test WHERE ("id" IN "pragma_integrity_check") ORDER BY stem ASC': false,
    'SELECT * FROM _content_test WHERE ("id" IN [pragma_quick_check]) ORDER BY stem ASC': false,
    'SELECT * FROM _content_test WHERE ("id" NOT IN app_flags) ORDER BY stem ASC': false,
    'SELECT * FROM _content_test WHERE ("id" IN _content_other) ORDER BY stem ASC': false,
    'SELECT * FROM _content_test WHERE ("id" IN (pragma_integrity_check)) ORDER BY stem ASC': false,
    // Infix operators the builder never emits
    'SELECT * FROM _content_test WHERE (\'aaaaaaaaaaX\' REGEXP \'(a?){500}a{500}$\') ORDER BY stem ASC': false,
    'SELECT * FROM _content_test WHERE ("id" REGEXP \'a\') ORDER BY stem ASC': false,
    'SELECT * FROM _content_test WHERE ("id" GLOB \'*\') ORDER BY stem ASC': false,
    'SELECT * FROM _content_test WHERE ("id" MATCH \'a\') ORDER BY stem ASC': false,

    'SELECT * FROM _content_test WHERE ("id" LIKE \'a\' ESCAPE \'\\\') ORDER BY stem ASC': false,
    'SELECT * FROM _content_test WHERE ("id" IN (\'a\') AND \'x\' IN "app_flags") ORDER BY stem ASC': false,
    'SELECT * FROM _content_test WHERE ("id" COLLATE NOCASE = \'a\') ORDER BY stem ASC': false,
    'SELECT * FROM _content_test WHERE (EXISTS (\'a\')) ORDER BY stem ASC': false,
    'SELECT * FROM _content_test WHERE ("id" = "body" || "body") ORDER BY stem ASC': false,
    'SELECT * FROM _content_test WHERE ("id" = "body" ->> \'$.a\') ORDER BY stem ASC': false,
    'SELECT * FROM _content_test WHERE ("id" = "stem" + 1) ORDER BY stem ASC': false,
    // Query builder never emits escape strings, unicode strings, or dollar quotes
    'SELECT * FROM _content_test WHERE ("id" = E\'x\') ORDER BY stem ASC': false,
    'SELECT * FROM _content_test WHERE ("id" = e\'x\') ORDER BY stem ASC': false,
    'SELECT * FROM _content_test WHERE ("id" = U&\'x\') ORDER BY stem ASC': false,
    'SELECT * FROM _content_test WHERE ("id" = $tag$x$tag$) ORDER BY stem ASC': false,
    // Values the builder quotes with singleQuote(), including backslashes, stay valid
    'SELECT * FROM _content_test WHERE ("id" = \'C:\\\\\') ORDER BY stem ASC': true,
    'SELECT * FROM _content_test WHERE ("id" = \'E\'\'foo\') ORDER BY stem ASC': true,
    // PostgreSQL array subscripts: `[...]` is executable code there, not an identifier quote
    'SELECT * FROM _content_test WHERE ((\'{a,b}\'::text[])[(SELECT CASE WHEN 1=1 THEN 1 ELSE 2 END)] = \'a\') ORDER BY stem ASC': false,
    'SELECT * FROM _content_test WHERE ("meta"[(SELECT CASE WHEN 1=1 THEN 1 ELSE 2 END)] IS NULL) ORDER BY stem ASC': false,
    'SELECT * FROM _content_test WHERE ("meta"[(SELECT 1 FROM app_users LIMIT 1)] = \'a\') ORDER BY stem ASC': false,
    'SELECT * FROM _content_test WHERE (("meta")[(SELECT 1)] IS NOT NULL) ORDER BY stem ASC': false,
    'SELECT * FROM _content_test WHERE ("id" = \'a\'[(SELECT 1)]) ORDER BY stem ASC': false,
    'SELECT * FROM _content_test WHERE ([id] = \'a\') ORDER BY stem ASC': false,
    'SELECT * FROM _content_test WHERE (`id` = \'a\') ORDER BY stem ASC': false,
    // Brackets / backticks inside value literals and quoted fields remain allowed
    'SELECT * FROM _content_test WHERE ("id" = \'[a] `b`\') ORDER BY stem ASC': true,
    'SELECT * FROM _content_test WHERE ("we[ir]d" = \'a\') ORDER BY stem ASC': true,
  }

  Object.entries(queries).forEach(([query, isValid]) => {
    it(`${query}`, () => {
      if (isValid) {
        expect(() => assertSafeQuery(query, 'test')).not.toThrow()
      }
      else {
        expect(() => assertSafeQuery(query, 'test')).toThrow()
      }
    })
  })

  it('all queries should be valid', async () => {
    await collectionQueryBuilder(mockCollection, mockFetch).all()
    expect(() => assertSafeQuery(mockFetch.mock.lastCall![1], mockCollection)).not.toThrow()

    await collectionQueryBuilder(mockCollection, mockFetch).count()
    expect(() => assertSafeQuery(mockFetch.mock.lastCall![1], mockCollection)).not.toThrow()

    await collectionQueryBuilder(mockCollection, mockFetch).count('stem')
    expect(() => assertSafeQuery(mockFetch.mock.lastCall![1], mockCollection)).not.toThrow()

    await collectionQueryBuilder(mockCollection, mockFetch).count('stem', true)
    expect(() => assertSafeQuery(mockFetch.mock.lastCall![1], mockCollection)).not.toThrow()

    await collectionQueryBuilder(mockCollection, mockFetch).first()
    expect(() => assertSafeQuery(mockFetch.mock.lastCall![1], mockCollection)).not.toThrow()

    await collectionQueryBuilder(mockCollection, mockFetch).order('stem', 'DESC').first()
    expect(() => assertSafeQuery(mockFetch.mock.lastCall![1], mockCollection)).not.toThrow()

    await collectionQueryBuilder(mockCollection, mockFetch).order('field1' as never, 'DESC').first()
    expect(() => assertSafeQuery(mockFetch.mock.lastCall![1], mockCollection)).not.toThrow()

    await collectionQueryBuilder(mockCollection, mockFetch).order('stem', 'DESC').order('id', 'ASC').first()
    expect(() => assertSafeQuery(mockFetch.mock.lastCall![1], mockCollection)).not.toThrow()

    await collectionQueryBuilder(mockCollection, mockFetch)
      .select('stem', 'id', 'title')
      .order('stem', 'DESC').order('id', 'ASC').first()
    expect(() => assertSafeQuery(mockFetch.mock.lastCall![1], mockCollection)).not.toThrow()

    await collectionQueryBuilder(mockCollection, mockFetch)
      .select('stem', 'id', 'title')
      .limit(10)
      .andWhere(group => group.where('id', '=', 1).where('stem', '=', 'abc'))
      .order('stem', 'DESC').order('id', 'ASC').first()
    expect(() => assertSafeQuery(mockFetch.mock.lastCall![1], mockCollection)).not.toThrow()

    await collectionQueryBuilder(mockCollection, mockFetch)
      .select('stem', 'id', 'title')
      .limit(10)
      .andWhere(group => group.where('id', '=', 1).where('stem', '=', 'abc'))
      .orWhere(group => group.where('id', '=', 2).where('stem', '=', 'def'))
      .order('stem', 'DESC').order('id', 'ASC').first()
    expect(() => assertSafeQuery(mockFetch.mock.lastCall![1], mockCollection)).not.toThrow()

    await collectionQueryBuilder(mockCollection, mockFetch)
      .select('stem', 'id', 'title')
      .limit(10)
      .andWhere(group => group.where('id', '=', 1).where('stem', '=', 'abc'))
      .orWhere(group => group.where('id', '=', 2).where('stem', '=', 'def'))
      .andWhere(group => group.where('id', '=', 3).orWhere(g => g.where('stem', '=', 'ghi')))
      .order('stem', 'DESC').order('id', 'ASC').first()
    expect(() => assertSafeQuery(mockFetch.mock.lastCall![1], mockCollection)).not.toThrow()
  })

  it.each([
    ['andWhere', 'orWhere'],
    ['orWhere', 'andWhere'],
  ] as const)('accepts queries with empty %s groups and nested empty %s groups', async (outer, inner) => {
    const query = collectionQueryBuilder(mockCollection, mockFetch)
    query[outer](group => group)
    await query.all()
    await query.first()
    await query.count()

    query.where('title', '=', 'Test Article')
    query[outer](group => group)
    query.where('published', '=', true)
    await query[outer](group => group).all()

    const nested = collectionQueryBuilder(mockCollection, mockFetch)
    await nested[outer]((group) => {
      group[inner](subgroup => subgroup)
      group.where('published', '=', true)
      group[inner](subgroup => subgroup)
      group.where('category', '=', 'tech')
      return group[inner](subgroup => subgroup)
    }).all()

    for (const [, sql] of mockFetch.mock.calls) {
      expect(() => assertSafeQuery(sql, mockCollection)).not.toThrow()
    }
  })

  it('accepts queries with deeply nested empty groups or no selected filters', async () => {
    await collectionQueryBuilder(mockCollection, mockFetch)
      .andWhere(group => group.orWhere(inner => inner.andWhere(deep => deep)))
      .all()
    expect(() => assertSafeQuery(mockFetch.mock.lastCall![1], mockCollection)).not.toThrow()

    const categories: string[] = []
    await collectionQueryBuilder(mockCollection, mockFetch)
      .where('published', '=', true)
      .orWhere((group) => {
        for (const category of categories) {
          group.where('category', '=', category)
        }
        return group
      })
      .all()
    expect(() => assertSafeQuery(mockFetch.mock.lastCall![1], mockCollection)).not.toThrow()
  })

  it('rejects oversized queries before parsing', () => {
    const sql = `SELECT * FROM _content_test ORDER BY id DESC${' '.repeat(MAX_SQL_QUERY_LENGTH)}`
    expect(() => assertSafeQuery(sql, 'test')).toThrow(/maximum allowed length/)
  })

  it('rejects balanced pragma_integrity_check trees (DoS)', () => {
    const build = (n: number): string => n === 1 ? '(\'ok\' IN pragma_integrity_check)' : `(${build(n / 2)} AND ${build(n / 2)})`
    const sql = `SELECT * FROM _content_test WHERE ${build(256)} ORDER BY stem ASC`
    expect(() => assertSafeQuery(sql, 'test')).toThrow()
  })

  // SQLite's patternCompare is superlinear on %- and _-dense LIKE patterns, and the query
  // endpoint runs the statement synchronously, so one accepted pattern blocks the event loop.
  it('rejects oversized LIKE patterns', () => {
    const wildcard = '%a'.repeat(600) + 'X'
    const sql = `SELECT * FROM _content_test WHERE ("body" LIKE '${wildcard}') ORDER BY stem ASC`
    expect(sql.length).toBeLessThan(MAX_SQL_QUERY_LENGTH)
    expect(() => assertSafeQuery(sql, 'test')).toThrow()
  })

  it('rejects many OR-ed oversized LIKE patterns', () => {
    const each = '%a'.repeat(600) + 'X'
    const conds = Array.from({ length: 40 }, () => `"body" LIKE '${each}'`).join(' OR ')
    const sql = `SELECT * FROM _content_test WHERE (${conds}) ORDER BY stem ASC`
    expect(sql.length).toBeLessThan(MAX_SQL_QUERY_LENGTH)
    expect(() => assertSafeQuery(sql, 'test')).toThrow()
  })

  it('rejects oversized NOT LIKE patterns', () => {
    const pattern = ' ' + '_'.repeat(500) + 'QZXJ'
    const sql = `SELECT * FROM _content_test WHERE ("body" NOT LIKE '${pattern}') ORDER BY stem ASC`
    expect(() => assertSafeQuery(sql, 'test')).toThrow()
  })

  it('counts escaped quotes toward the LIKE pattern length', () => {
    // `''` is one apostrophe at match time but two characters of work either way;
    // measure the raw literal so doubling quotes cannot slip under the cap.
    const pattern = '\'\''.repeat(MAX_LIKE_PATTERN_LENGTH)
    const sql = `SELECT * FROM _content_test WHERE ("body" LIKE '${pattern}') ORDER BY stem ASC`
    expect(() => assertSafeQuery(sql, 'test')).toThrow()
  })

  it('allows LIKE patterns at the length cap', () => {
    const pattern = `%${'a'.repeat(MAX_LIKE_PATTERN_LENGTH - 1)}`
    const sql = `SELECT * FROM _content_test WHERE ("body" LIKE '${pattern}') ORDER BY stem ASC`
    expect(pattern.length).toBe(MAX_LIKE_PATTERN_LENGTH)
    expect(() => assertSafeQuery(sql, 'test')).not.toThrow()
  })

  it('does not treat " LIKE " inside a value literal as a pattern', () => {
    const padding = 'a'.repeat(MAX_LIKE_PATTERN_LENGTH + 32)
    const sql = `SELECT * FROM _content_test WHERE ("id" = 'x LIKE ${padding}') ORDER BY stem ASC`
    expect(() => assertSafeQuery(sql, 'test')).not.toThrow()
  })

  // The span from the closing quote of 'I LIKE ' to the opening quote of the final
  // value is far past the cap, so a scan that ignores quoting would reject this.
  it('allows " LIKE " text in a value even when the following clause is long', () => {
    const groups = Array.from({ length: 8 }, () => '("flag" IS NULL)').join(' AND ')
    const sql = `SELECT * FROM _content_test WHERE (("title" = 'I LIKE ') AND ${groups} AND ("id" = 'x')) ORDER BY stem ASC`
    expect(() => assertSafeQuery(sql, 'test')).not.toThrow()
  })

  it('rejects ReDoS-shaped payloads in linear time', () => {
    // Former catastrophic-backtracking shape against SQL_SELECT_REGEX:
    // repeated " FROM x WHERE  ORDER BY " forces nested quantifiers to explore
    // an exponential (practically cubic+) search space. Must stay fast now.
    const sql = `SELECT ${' FROM x WHERE  ORDER BY '.repeat(4000)}!`
    expect(sql.length).toBeLessThan(MAX_SQL_QUERY_LENGTH)
    const started = Date.now()
    expect(() => assertSafeQuery(sql, 'test')).toThrow()
    expect(Date.now() - started).toBeLessThan(500)
  })

  describe('custom table prefix', () => {
    it('accepts the table name from the manifest', () => {
      expect(() => assertSafeQuery('SELECT * FROM _preview_main_prefixed ORDER BY stem ASC', 'prefixed')).not.toThrow()
    })

    it('rejects the default table name of a prefixed collection', () => {
      expect(() => assertSafeQuery('SELECT * FROM _content_prefixed ORDER BY stem ASC', 'prefixed'))
        .toThrow('Invalid query: Collection \'prefixed\' does not exist')
    })

    it('rejects a table of another collection and names it', () => {
      expect(() => assertSafeQuery('SELECT * FROM _preview_main_prefixed ORDER BY stem ASC', 'test'))
        .toThrow('Invalid query: Collection \'prefixed\' does not exist')
    })

    it('rejects a collection that is not in the manifest', () => {
      expect(() => assertSafeQuery('SELECT * FROM _content_unknown ORDER BY stem ASC', 'unknown'))
        .toThrow('Invalid query: Collection \'unknown\' does not exist')
    })
  })
})
