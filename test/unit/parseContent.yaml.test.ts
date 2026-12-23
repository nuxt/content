import { describe, test, expect, assert } from 'vitest'
import { z } from 'zod'
import { parseContent } from '../utils/content'
import { defineCollection } from '../../src/utils'
import { resolveCollection } from '../../src/utils/collection'
import { initiateValidatorsContext } from '../../src/utils/dependencies'

describe('Parser (.yml)', async () => {
  await initiateValidatorsContext()

  const collection = resolveCollection('content', defineCollection({
    type: 'data',
    source: 'content/**',
    schema: z.object({
      body: z.any(),
    }),
  }))!
  test('key:value', async () => {
    const parsed = await parseContent('content/index.yml', 'key: value', collection)

    expect(parsed).toHaveProperty('id')
    assert(parsed.id === 'content/index.yml')

    expect(parsed.meta).toHaveProperty('key', 'value')
  })

  test.each([
    ['document start marker', '---\nkey: value\nother: 1'],
    ['document start and end markers', '---\nkey: value\nother: 1\n---\n'],
    ['comment before the marker', '# comment\n\n---\nkey: value\nother: 1'],
    ['comment after the marker', '--- # comment\nkey: value\nother: 1'],
    ['YAML 1.2 directive', '%YAML 1.2\n---\nkey: value\nother: 1'],
    ['CRLF line endings', '---\r\nkey: value\r\nother: 1\r\n'],
  ])('%s', async (_, content) => {
    const parsed = await parseContent('content/index.yml', content, collection)

    expect(parsed.meta).toMatchObject({ key: 'value', other: 1 })
  })

  test('directives that change the values are not dropped', async () => {
    const yaml11 = await parseContent('content/index.yml', '%YAML 1.1\n---\nother: 012', collection)
    const tag = await parseContent('content/index.yml', '%TAG !e! tag:yaml.org,2002:\n---\nother: !e!str 123', collection)

    expect(yaml11.meta).not.toHaveProperty('other', 12)
    expect(tag.meta).not.toHaveProperty('other', 123)
  })

  test('only the first document is used', async () => {
    const parsed = await parseContent('content/index.yml', '---\nkey: value\n---\nkey: second', collection)

    expect(parsed.meta).toHaveProperty('key', 'value')
  })

  test('array', async () => {
    const parsed = await parseContent('content/index.yml', '- item 1 \n- item 2', collection)

    expect(parsed).toHaveProperty('id')
    assert(parsed.id === 'content/index.yml')

    expect(parsed).haveOwnProperty('body')
    expect(Array.isArray(parsed.body)).toBeTruthy()
    expect(parsed.body).toHaveLength(2)
    expect(parsed.body).toMatchObject(['item 1', 'item 2'])
  })
})
