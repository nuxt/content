import components from 'comark/plugins/components'
import { createContent } from 'comark-content'
import yaml from 'comark-content/plugins/yaml'
import { expect, it } from 'vitest'
import fileMeta from '../../../../../src/runtime/v3/server/file-meta'
import { expandFrontmatter } from '../../../../../src/runtime/v3/server/frontmatter'

async function parse(frontmatter: string, extension = 'md') {
  const source = {
    keys: () => [`page.${extension}`],
    getItem: () => extension === 'yml' ? frontmatter : `---\n${frontmatter}\n---\n# Page`,
    getItemRaw: () => null,
  }
  const content = createContent('docs', { source, plugins: [yaml(), fileMeta()] })
  return (await content.list())[0]!.data
}

it('expands component YAML only in v3, sharing the document gap limit', async () => {
  const source = {
    keys: () => ['page.md'],
    getItem: () => `---
items.1024: full
---
::component-code
---
props:
  avatar.src: /avatar.png
  tags.1: extra
  constructor.prototype.bad: ignored
---
::`,
    getItemRaw: () => null,
  }
  const markdown = { plugins: [components()] }
  const native = createContent('native', { source, markdown })
  const compat = createContent('compat', { source, markdown, plugins: [fileMeta()] })
  expect((await native.get('/page'))?.nodes).toMatchObject([['component-code', { ':props': { 'avatar.src': '/avatar.png' } }]])
  expect((await compat.get('/page'))?.nodes).toEqual([['component-code', { ':props': { avatar: { src: '/avatar.png' }, tags: [] } }]])
})

it('preserves list declarations under noncanonical indices', async () => {
  const data = await parse('rows.00.tags: [first, second]\nrows: [{ title: Row }]\nrows.0.tags.length: 1')
  expect(data.rows).toEqual([{ title: 'Row', tags: ['first', 'second'] }])
})

it('bounds deeply dotted paths before replacing their parent', () => {
  expect(expandFrontmatter({ ['a.'.repeat(12000) + 'x']: 1, a: false })).toEqual({ a: false })
})

it('applies the same dotted depth limit to page and component fields', () => {
  const fields = { ['a.'.repeat(127) + 'x']: 1, ['b.'.repeat(128) + 'x']: 2 }
  const attrs = { ':props': fields, ':items': [{ 'avatar.src': 'x' }] }
  const page = expandFrontmatter(fields, [['example', attrs]])
  expect(page).toHaveProperty('a.'.repeat(127) + 'x', 1)
  expect(page).not.toHaveProperty('b')
  expect(attrs).toEqual({ ':props': page, ':items': [{ avatar: { src: 'x' } }] })
})

it('keeps already nested metadata beyond the dotted depth limit', () => {
  let fields: Record<string, unknown> = { label: 'deep' }
  for (let i = 0; i < 130; i++) fields = { child: fields }
  const attrs = { ':props': fields }
  expect(expandFrontmatter(fields, [['example', attrs]])).toEqual(fields)
  expect(attrs[':props']).toEqual(fields)
})

it('merges dotted and nested Markdown frontmatter in document order', async () => {
  const data = await parse(`navigation.icon: x
navigation:
  title: Home
  badge.color: green
navigation.badge.label: New`)
  expect(data.navigation).toEqual({ icon: 'x', title: 'Home', badge: { color: 'green', label: 'New' } })
  expect(Object.keys(data)).not.toContain('navigation.icon')
})

it('normalizes numeric segments like MDC', async () => {
  const data = await parse('items.0.title: First\nitems.01.title: Second', 'markdown')
  expect(data.items).toEqual([{ title: 'First' }, { title: 'Second' }])
})

it('keeps distinct numeric field names at the root', async () => {
  const data = await parse('"01": first\n"1": second\nnavigation.icon: x')
  expect(data).toMatchObject({ '01': 'first', '1': 'second', 'navigation': { icon: 'x' } })
})

it('keeps explicit YAML mappings and lists when expanding dotted keys', async () => {
  const data = await parse(`settings:
  "0": first
  "01": second
  length: label
items.length: 3
items:
  - title: First`)
  expect(data.settings).toEqual({ '0': 'first', '01': 'second', 'length': 'label' })
  expect(Array.isArray(data.items)).toBe(true)
  expect(data.items.length).toBe(3)
  expect(data.items[0].title).toBe('First')
})

it('only charges gaps that survive in the document', async () => {
  const data = await parse(`a.10235e-1: x
b.items.1000: x
b: false
c.100: y
c.0: z
d.925: last`)
  expect(data.b).toBe(false)
  expect(data.c[100]).toBe('y')
  expect(data.d[925]).toBe('last')
})

it('resolves duplicate paths before expanding children', async () => {
  const data = await parse(`navigation:
  badge: false
navigation.badge.label: New
navigation.badge: {}`)
  expect(data.navigation.badge).toEqual({ label: 'New' })
})

it('counts explicit array lengths against the same gap budget as indices', async () => {
  const data = await parse('items.0: a\nitems.length: 5\nother.1021: ignored\nother.0: b\nother.length: -1')
  expect(data.items.length).toBe(5)
  expect(data.items[0]).toBe('a')
  expect(data.other).toEqual(['b'])
})

it('does not truncate authored lists when a dotted length follows them', async () => {
  const data = await parse('items: [first, second]\nitems.length: 1\ntags.0: first\ntags.length: 0')
  expect(data.items).toEqual(['first', 'second'])
  expect(data.tags).toEqual([])
})

it('protects authored lists reached through equivalent numeric paths', async () => {
  const data = await parse('rows.01: [first, second]\nrows.1.length: 1')
  expect(data.rows[1]).toEqual(['first', 'second'])
})

it('recognizes nested lists before expanding equivalent numeric paths', async () => {
  const data = await parse(`rows.00.length: 3
rows: [[first, second]]
groups.0.tags.length: 3
groups.00.tags: [first, second]
groups.000.items.000.length: 3
groups.00.items.00: [first, second]
fields.name: Example
fields.0.tags.length: 3
fields.00.tags: [first, second]
settings:
  "00": { label: Zero }
  "0": [first]`)
  expect(data.rows[0]).toEqual(['first', 'second', undefined])
  expect(data.rows[0]).toHaveLength(3)
  expect(data.groups[0].tags).toStrictEqual(data.rows[0])
  expect(data.groups[0].items[0]).toStrictEqual(data.rows[0])
  expect(data.fields['0'].tags).toEqual({ length: 3 })
  expect(data.fields['00'].tags).toEqual(['first', 'second'])
  expect(data.settings).toEqual({ '00': { label: 'Zero' }, '0': ['first'] })
})

it('bounds sparse writes before serializing frontmatter', () => {
  const data = expandFrontmatter({
    'items.1e9.title': 'ignored',
    'items.01.title': 'Second',
    'items.4294967294': 'ignored',
    'items.length': 1e9,
  })
  expect(data.items.length).toBe(2)
  expect(JSON.stringify(data)).toBe('{"items":[null,{"title":"Second"}]}')
})

it('only reserves contiguous slots from plugin arrays', () => {
  const items = ['first']
  items[2048] = 'ignored'
  expect(expandFrontmatter({ items }).items).toEqual(['first'])
})

it('shares the gap budget across arrays without dropping contiguous entries', async () => {
  const data = await parse('a.1024: x\na.1025: y\nb.0: z\nb.2: ignored')
  expect(data.a.length).toBe(1026)
  expect(data.b).toEqual(['z'])
})

it('keeps authored entries when a duplicate index comes first and no gaps remain', async () => {
  const data = await parse(`a.1024: x
items.1: old
items: [first, second]
rows.1.title: old
rows: [{ title: first }, { title: second }]
other.1: ignored`)
  expect(data.items).toEqual(['first', 'second'])
  expect(data.rows).toEqual([{ title: 'first' }, { title: 'second' }])
  expect(data.other).toEqual([])
})

it('does not restore a discarded list’s length when its parent is replaced', () => {
  const data = expandFrontmatter({
    'rows': [{ items: ['first', 'second'] }],
    'rows.00': {},
    'rows.000.items.0': 'replacement',
  })
  expect(data.rows).toStrictEqual([{ items: ['replacement'] }])
})

it('keeps shared input containers independent when refunding array gaps', () => {
  const list: string[] = []
  const mapping = {}
  const data = expandFrontmatter({
    'items': list,
    'rows.0': list,
    'items.1024': 'first',
    'rows.00': false,
    'other.1': 'ignored',
    'a': mapping,
    'b': mapping,
    'a.label': 'A',
  })
  expect(data.items[1024]).toBe('first')
  expect(data.other).toEqual([])
  expect(data.b).toEqual({})
  expect(list).toEqual([])
  expect(mapping).toEqual({})
})

it('preserves plugin dates without writing dotted children into them', () => {
  const published = new Date('2026-01-02T03:04:05Z')
  const data = expandFrontmatter({ 'published': published, 'published.label': 'ignored', 'meta.updated': published })
  expect(data.published).toEqual(published)
  expect(data.meta.updated).toEqual(published)
  expect(published).not.toHaveProperty('label')
})

it('keeps an explicit false parent', async () => {
  const data = await parse('navigation: false\nnavigation.icon: x')
  expect(data.navigation).toBe(false)
  expect(Object.keys(data)).not.toContain('navigation.icon')
})

it('keeps literal constructor fields without allowing dotted traversal', () => {
  const data = expandFrontmatter({
    'constructor': 'Builder',
    'settings': { constructor: { label: 'Preview' } },
    'settings.constructor.extra': 'ignored',
    'navigation.constructor': 'ignored',
  })
  expect(data).toEqual({ constructor: 'Builder', settings: { constructor: { label: 'Preview' } } })
})

it('preserves literal prototype fields without allowing dotted traversal', async () => {
  const data = await parse(`title: Example
prototype: draft
settings:
  prototype: { label: Preview }
settings.prototype.extra: ignored
navigation.prototype: ignored`)
  expect(data).toEqual({ title: 'Example', prototype: 'draft', settings: { prototype: { label: 'Preview' } } })
})

it('skips unsafe segments including terminal keys', async () => {
  const data = await parse(`navigation.icon: x
navigation.__proto__: []
navigation.constructor.prototype.polluted: true
navigation.prototype.label: bad
__proto__.polluted: true`)
  expect(data.navigation).toStrictEqual({ icon: 'x' })
  expect(Object.getPrototypeOf(data.navigation)).toBe(Object.prototype)
  expect({}).not.toHaveProperty('polluted')
})

it('leaves standalone YAML keys alone', async () => {
  const data = await parse('navigation.icon: x', 'yml')
  expect(data).toEqual({ 'navigation.icon': 'x' })
})
