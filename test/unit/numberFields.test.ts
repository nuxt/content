// @vitest-environment node
import { DatabaseSync } from 'node:sqlite'
import { PGlite } from '@electric-sql/pglite'
import * as v from 'valibot'
import { beforeAll, describe, expect, test } from 'vitest'
import { z } from 'zod'
import { z as z4 } from 'zod/v4'
import { defineCollection, generateCollectionInsert, generateCollectionTableDefinition, resolveCollection } from '../../src/utils/collection'
import { generateCollectionInsert as generatePreviewInsert } from '../../src/runtime/internal/preview/collection'
import { initiateValidatorsContext } from '../../src/utils/dependencies'

const databases = {
  sqlite: async () => {
    const db = new DatabaseSync(':memory:')
    return { exec: async (sql: string) => db.exec(sql), all: async (sql: string) => db.prepare(sql).all() }
  },
  postgres: async () => {
    const db = new PGlite()
    return { exec: (sql: string) => db.exec(sql), all: async (sql: string) => (await db.query(sql)).rows }
  },
}

const schemas = {
  'zod v3': z.object({ order: z.number().int(), price: z.number(), rating: z.number().nullable(), time: z.number().optional() }),
  'zod v4': z4.object({ order: z4.int(), price: z4.number(), rating: z4.number().nullable(), time: z4.number().optional() }),
  'valibot': v.object({ order: v.pipe(v.number(), v.integer()), price: v.number(), rating: v.nullable(v.number()), time: v.optional(v.number()) }),
}

describe.each(Object.keys(databases) as Array<keyof typeof databases>)('number fields in %s', (database) => {
  beforeAll(async () => {
    await initiateValidatorsContext()
  })

  async function insert(schema: unknown, documents: Record<string, unknown>[]) {
    const collection = resolveCollection('content', defineCollection({ type: 'data', source: '**', schema } as never))!
    const db = await databases[database]()
    await db.exec(generateCollectionTableDefinition(collection))
    for (const document of documents) {
      const { queries } = generateCollectionInsert(collection, { stem: 'foo', extension: 'yml', meta: {}, ...document } as never)
      for (const query of queries) {
        await db.exec(query)
      }
    }
    return { collection, db }
  }

  test.each(Object.keys(schemas) as Array<keyof typeof schemas>)('keeps values and sorts by number (%s)', async (name) => {
    const { collection, db } = await insert(schemas[name], [
      { id: 'a', order: 10, price: 19.99, rating: 4.5, time: 1767225600000 },
      { id: 'b', order: 9, price: 0.1, rating: null },
      { id: 'c', order: 2, price: 3, rating: 5 },
    ])

    expect(collection.fields).toMatchObject({ order: 'number', price: 'number' })
    expect(await db.all('SELECT id, "order", price, time FROM _content_content ORDER BY "order" ASC')).toEqual([
      { id: 'c', order: 2, price: 3, time: null },
      { id: 'b', order: 9, price: 0.1, time: null },
      { id: 'a', order: 10, price: 19.99, time: 1767225600000 },
    ])
    expect(await db.all('SELECT id FROM _content_content WHERE ("order" > \'9\')')).toEqual([{ id: 'a' }])
    expect(await db.all('SELECT id FROM _content_content WHERE ("price" = \'19.99\')')).toEqual([{ id: 'a' }])
  }, 60_000)

  test.each(['first', '', ' ', true, []])('stores NULL for the invalid number %j and keeps the document', async (order) => {
    const document = { stem: 'foo', extension: 'yml', meta: {}, order, price: '1.5', rating: null }
    const { collection, db } = await insert(schemas['zod v3'], [{ id: 'a', ...document }])
    // The preview writer has its own insert statement
    await db.exec(generatePreviewInsert({ ...collection, schema: { ...collection.extendedSchema, definitions: { content: collection.extendedSchema.definitions.__SCHEMA__ } } } as never, { id: 'b', ...document }))

    expect(await db.all('SELECT id, "order", price FROM _content_content ORDER BY id')).toEqual([
      { id: 'a', order: null, price: 1.5 },
      { id: 'b', order: null, price: 1.5 },
    ])
  }, 60_000)

  test.each([
    ['zod v3', z.object({ order: z.number().int().nullable() })],
    ['zod v4', z4.object({ order: z4.int().nullable() })],
    ['valibot', v.object({ order: v.nullable(v.pipe(v.number(), v.integer())) })],
  ])('treats nullable integers as numbers (%s)', async (_, schema) => {
    const { collection, db } = await insert(schema, [
      { id: 'a', order: 2 },
      { id: 'b', order: null },
      { id: 'c', order: 'first' },
      { id: 'd', order: Number.NaN },
    ])

    expect(collection.fields).toMatchObject({ order: 'number' })
    expect(await db.all('SELECT id, "order" FROM _content_content ORDER BY id')).toEqual([
      { id: 'a', order: 2 },
      { id: 'b', order: null },
      { id: 'c', order: null },
      { id: 'd', order: null },
    ])
  }, 60_000)

  test.each([
    ['zod v3', z.object({ order: z.number().int().nullable().default(null), price: z.number().default(1.5) })],
    ['zod v4', z4.object({ order: z4.int().nullable().default(null), price: z4.number().default(1.5) })],
  ])('accepts null and a number as the default (%s)', async (_, schema) => {
    const { db } = await insert(schema, [{ id: 'a' }, { id: 'b', order: 2, price: 3 }])

    expect(await db.all('SELECT id, "order", price FROM _content_content ORDER BY id')).toEqual([
      { id: 'a', order: null, price: 1.5 },
      { id: 'b', order: 2, price: 3 },
    ])
  }, 60_000)
})
