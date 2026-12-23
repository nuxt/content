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

it('shares the gap budget across arrays without dropping contiguous entries', async () => {
  const data = await parse('a.1024: x\na.1025: y\nb.0: z\nb.2: ignored')
  expect(data.a.length).toBe(1026)
  expect(data.b).toEqual(['z'])
})

it('keeps an explicit false parent', async () => {
  const data = await parse('navigation: false\nnavigation.icon: x')
  expect(data.navigation).toBe(false)
  expect(Object.keys(data)).not.toContain('navigation.icon')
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
