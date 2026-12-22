import { comarkContent } from 'comark-content'
import yaml from 'comark-content/plugins/yaml'
import { expect, it } from 'vitest'
import fileMeta from '../../../../../src/runtime/v3/server/file-meta'

async function parse(frontmatter: string, extension = 'md') {
  const source = {
    keys: () => [`page.${extension}`],
    getItem: () => extension === 'yml' ? frontmatter : `---\n${frontmatter}\n---\n# Page`,
    getItemRaw: () => null,
  }
  const content = comarkContent('docs', { source, plugins: [yaml(), fileMeta()] })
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
