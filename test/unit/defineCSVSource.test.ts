import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'pathe'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { z } from 'zod'
import type { Nuxt } from '@nuxt/schema'
import { parseContent } from '../utils/content'
import { defineCollection } from '../../src/utils'
import { resolveCollection } from '../../src/utils/collection'
import { initiateValidatorsContext } from '../../src/utils/dependencies'

describe('defineCSVSource', async () => {
  await initiateValidatorsContext()

  let rootDir: string
  beforeEach(async () => {
    rootDir = await mkdtemp(join(tmpdir(), 'nuxt-content-csv-'))
    await mkdir(join(rootDir, 'content'))
  })
  afterEach(async () => {
    await rm(rootDir, { recursive: true, force: true })
  })

  async function readRows(csv: string, csvDelimiter?: string) {
    const collection = resolveCollection('people', defineCollection({
      type: 'data',
      source: 'people.csv',
      schema: z.object({ name: z.string(), note: z.string() }),
    }))!
    const source = collection.source![0]!

    await writeFile(join(rootDir, 'content/people.csv'), csv)
    await source.prepare!({ rootDir, csvDelimiter })

    const nuxtMock = { options: { content: { build: { csv: { delimiter: csvDelimiter } } } }, callHook: () => {} } as unknown as Nuxt
    const rows = []
    for (const key of await source.getKeys!()) {
      const { name, note } = await parseContent(`people/${key}`, await source.getItem!(key), collection, nuxtMock)
      rows.push([key, name, note])
    }
    return rows
  }

  test.each([
    ['LF', '\n'],
    ['CRLF', '\r\n'],
  ])('one item per row with %s line endings', async (_, eol) => {
    const rows = [
      ['people.csv#1', 'Alice', 'one'],
      ['people.csv#2', 'Bob', 'two'],
    ]

    expect(await readRows(['name,note', 'Alice,one', 'Bob,two', ''].join(eol))).toEqual(rows)
    expect(await readRows(['name,note', 'Alice,one', 'Bob,two'].join(eol))).toEqual(rows)
  })

  test('no items when there is only a header', async () => {
    expect(await readRows('name,note\n')).toEqual([])
    expect(await readRows('')).toEqual([])
  })

  test('line breaks inside quoted fields do not split the row', async () => {
    const csv = [
      'name,"note"',
      'Alice,"line 1\nline 2, ""quoted""\n"',
      '"Bob\nJr.",""',
      'Carol,ok',
    ].join('\n')

    expect(await readRows(csv)).toEqual([
      ['people.csv#1', 'Alice', 'line 1\nline 2, "quoted"\n'],
      ['people.csv#2', 'Bob\nJr.', ''],
      ['people.csv#3', 'Carol', 'ok'],
    ])
  })

  test('quotes inside unquoted fields do not open a quoted field', async () => {
    expect(await readRows('name,note\nPipe,5" wide\nTube,3" tall\nRod,ok')).toEqual([
      ['people.csv#1', 'Pipe', '5" wide'],
      ['people.csv#2', 'Tube', '3" tall'],
      ['people.csv#3', 'Rod', 'ok'],
    ])
    // `;` is not the delimiter
    expect(await readRows('name,note\nPipe,5;" wide\nTube,ok')).toEqual([
      ['people.csv#1', 'Pipe', '5;" wide'],
      ['people.csv#2', 'Tube', 'ok'],
    ])
  })

  test('custom delimiter', async () => {
    expect(await readRows('name:note\nAlice:"line 1\nline 2"\nBob:3," wide\nCarol:ok', ':')).toEqual([
      ['people.csv#1', 'Alice', 'line 1\nline 2'],
      ['people.csv#2', 'Bob', '3," wide'],
      ['people.csv#3', 'Carol', 'ok'],
    ])
  })

  test('byte order mark before a header with a line break', async () => {
    expect(await readRows('\uFEFF"full\nid",name,note\n1,Alice,ok')).toEqual([
      ['people.csv#1', 'Alice', 'ok'],
    ])
  })
})
