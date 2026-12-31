import { hash } from 'ohash'
import type { Collection, ResolvedCollection, CollectionSource, DefinedCollection, ResolvedCollectionSource, CustomCollectionSource, ResolvedCustomCollectionSource } from '../types/collection'
import { getOrderedSchemaKeys, describeProperty, getCollectionFieldsTypes } from '../runtime/internal/schema'
import type { Draft07, ModuleOptions, ParsedContentFile } from '../types'
import { defineLocalSource, defineGitSource } from './source'
import { emptyStandardSchema, mergeStandardSchema, metaStandardSchema, pageStandardSchema, infoStandardSchema, detectSchemaVendor, replaceComponentSchemas } from './schema'
import { logger } from './dev'
import nuxtContentContext from './context'
import { formatDate, formatDateTime } from './content/transformers/utils'

export const DEFAULT_TABLE_PREFIX = '_content_'

export function resolveTablePrefix(prefix?: string) {
  if (!prefix) {
    return DEFAULT_TABLE_PREFIX
  }
  if (!/^[a-z_]\w*$/i.test(prefix)) {
    throw new Error(`[@nuxt/content] Invalid \`tablePrefix\` "${prefix}": it must start with a letter or an underscore and only contain letters, digits and underscores.`)
  }
  return prefix
}

const DEFAULT_PRUNE_MAX_AGE = 7 * 24 * 60 * 60

export function resolvePruneUnusedPrefixes(tablePrefix: string, option: ModuleOptions['pruneUnusedPrefixes'] = tablePrefix !== DEFAULT_TABLE_PREFIX): false | { maxAge: number } {
  if (!option) {
    return false
  }
  const maxAge = option === true ? DEFAULT_PRUNE_MAX_AGE : (option.maxAge ?? DEFAULT_PRUNE_MAX_AGE)
  if (!Number.isFinite(maxAge) || maxAge < 60 * 60) {
    throw new Error(`[@nuxt/content] Invalid \`pruneUnusedPrefixes.maxAge\` "${maxAge}": it must be a number of seconds, at least 3600 (one hour).`)
  }
  return { maxAge }
}

export function getTableName(name: string, prefix: string = DEFAULT_TABLE_PREFIX) {
  return `${prefix}${name}`
}

export function defineCollection<T>(collection: Collection<T>): DefinedCollection {
  let standardSchema: Draft07 = emptyStandardSchema

  // Resolve schema context and convert schema to JSON Schema
  if (collection.schema) {
    const schemaCtx = nuxtContentContext().get(detectSchemaVendor(collection.schema))
    standardSchema = schemaCtx.toJSONSchema(collection.schema!, '__SCHEMA__')
  }
  standardSchema.definitions.__SCHEMA__ = replaceComponentSchemas(standardSchema.definitions.__SCHEMA__)!

  let extendedSchema: Draft07 = standardSchema
  if (collection.type === 'page') {
    extendedSchema = mergeStandardSchema(pageStandardSchema, extendedSchema)
  }

  extendedSchema = mergeStandardSchema(metaStandardSchema, extendedSchema)

  return {
    type: collection.type,
    source: resolveSource(collection.source),
    schema: standardSchema,
    extendedSchema: extendedSchema,
    fields: getCollectionFieldsTypes(extendedSchema),
    indexes: collection.indexes,
  }
}

export function defineCollectionSource(source: CustomCollectionSource): ResolvedCustomCollectionSource {
  const resolvedSource = resolveSource({ ...source, cwd: '', include: '' })?.[0]

  if (!resolvedSource) {
    throw new Error('Invalid collection source')
  }

  return {
    _custom: true,
    ...resolvedSource,
  }
}

export function resolveCollection(name: string, collection: DefinedCollection, tablePrefix?: string): ResolvedCollection | undefined {
  if (/^[a-z_]\w*$/i.test(name) === false) {
    logger.warn([
      `Collection name "${name}" is invalid. Collection names must be valid JavaScript identifiers. This collection will be ignored.`,
    ].join('\n'))

    return undefined
  }

  return {
    ...collection,
    name,
    type: collection.type || 'page',
    tableName: getTableName(name, tablePrefix),
    private: name === 'info',
  }
}

export function resolveCollections(collections: Record<string, DefinedCollection>, tablePrefix?: string): ResolvedCollection[] {
  collections.info = {
    type: 'data',
    source: undefined,
    schema: infoStandardSchema,
    extendedSchema: infoStandardSchema,
    fields: {},
  }

  return Object.entries(collections)
    .map(([name, collection]) => resolveCollection(name, collection, tablePrefix))
    .filter(Boolean) as ResolvedCollection[]
}

/**
 * Process collection source and return refined source
 */
function resolveSource(source: string | CollectionSource | CollectionSource[] | undefined): ResolvedCollectionSource[] | undefined {
  if (!source) {
    return undefined
  }

  if (typeof source === 'string') {
    return [defineLocalSource({ include: source })]
  }

  const sources: CollectionSource[] = Array.isArray(source) ? source : [source]

  return sources.map((source) => {
    if ((source as ResolvedCollectionSource)._resolved) {
      return source as ResolvedCollectionSource
    }

    if (source.repository) {
      return defineGitSource(source)
    }

    return defineLocalSource(source)
  })
}

/**
 * Limit of 100KB comes from a limitation in Cloudflare D1
 * @see https://developers.cloudflare.com/d1/platform/limits/
 */
export const MAX_SQL_QUERY_SIZE = 100000

/**
 * When we split a value in multiple SQL queries, we want to allow for a buffer
 * so if the rest of the query is a bit long, we will not hit the 100KB limit
 * NOTE: This is the byte limit, not the character limit
 */
export const SLICE_SIZE = 70000

const encoder = new TextEncoder()

/**
 * Calculate UTF-8 byte length of a string
 */
export function utf8ByteLength(str: string): number {
  return encoder.encode(str).byteLength
}

/**
 * Return the largest character index such that str.slice(0, result) has UTF-8 byte length <= targetBytes
 */
export function charIndexAtByteOffset(str: string, targetBytes: number): number {
  const buf = new Uint8Array(targetBytes)
  const { read } = encoder.encodeInto(str, buf)
  return read
}

function isIndexColumn(collection: ResolvedCollection, column: string) {
  return column === 'id' || !!collection.fields[column]
}

// Convert collection data to SQL insert statement
export function generateCollectionInsert(collection: ResolvedCollection, data: ParsedContentFile): { queries: string[], hash: string } {
  const fields: string[] = []
  const values: Array<string | number | boolean> = []

  const sortedKeys = getOrderedSchemaKeys(collection.extendedSchema)

  sortedKeys.forEach((key) => {
    const property = describeProperty(collection.extendedSchema, key)
    // const value = (collection.extendedSchema).shape[key]

    const defaultValue = 'default' in property ? property.default : 'NULL'

    const valueToInsert = (typeof data[key] === 'undefined' || String(data[key]) === 'null')
      ? defaultValue
      : data[key]

    fields.push(key)

    if (valueToInsert === 'NULL') {
      values.push(valueToInsert)
      return
    }

    if (property?.json) {
      values.push(`'${JSON.stringify(valueToInsert).replace(/'/g, '\'\'')}'`)
    }
    else if (property?.sqlType === 'BOOLEAN') {
      values.push(!!valueToInsert)
    }
    else if (property?.sqlType === 'INT') {
      values.push(Number(valueToInsert))
    }
    else if (property?.sqlType === 'DATE') {
      values.push(`'${formatDate(valueToInsert as string)}'`)
    }
    else if (property?.sqlType === 'DATETIME') {
      values.push(`'${formatDateTime(valueToInsert as string)}'`)
    }
    else if (property?.enum) {
      values.push(`'${String(valueToInsert).replace(/\n/g, '\\n').replace(/'/g, '\'\'')}'`)
    }
    else if ((property?.sqlType || '').match(/^(VARCHAR|TEXT)/)) {
      values.push(`'${String(valueToInsert).replace(/'/g, '\'\'')}'`)
    }
    else {
      values.push(String(valueToInsert))
    }
  })

  const valuesHash = hash(values)
  const insert = (rowHash: string) => `INSERT INTO ${collection.tableName} VALUES (${values.join(', ')}, '${rowHash}');`
  const sql = insert(valuesHash)
  const size = utf8ByteLength(sql)
  if (size < MAX_SQL_QUERY_SIZE) {
    return { queries: [sql], hash: valuesHash }
  }

  // A row may exceed the limit even when no individual field does. Defer
  // enough of the largest string literals to bring the entire INSERT under it.
  // A temporary prefix could collide with an existing unique value.
  const uniqueFields = new Set(collection.indexes?.flatMap(index =>
    index.unique && index.columns.every(column => isIndexColumn(collection, column)) ? index.columns : [],
  ))
  const columns = values.flatMap((value, index) => {
    if (fields[index] === 'id' || uniqueFields.has(fields[index]!) || typeof value !== 'string' || !value.startsWith('\'') || value.length <= 2) return []
    const text = value.slice(1, -1)
    return [{ index, text, bytes: utf8ByteLength(text) }]
  }).sort((a, b) => b.bytes - a.bytes)

  function getSliceIndex(text: string, bytes: number) {
    const end = charIndexAtByteOffset(text, bytes)
    if (end === text.length) return end
    let cut = end
    while (cut > 0 && ['\\', '"', '\''].includes(text[cut - 1]!)) cut--
    if (cut > 0) return cut
    // A full slice of escapes must still advance without splitting doubled SQL quotes.
    let start = end
    while (start > 0 && text[start - 1] === '\'') start--
    return end - (end - start) % 2
  }

  const update = (field: string, text: string, from: string, to: string) =>
    `UPDATE ${collection.tableName} SET ${field} = CONCAT(${field}, '${text}'), "__hash__" = '${to}' WHERE id = ${values[0]} AND "__hash__" = '${from}';`

  // Reserve room for the longest intermediate hash in both kinds of statement.
  const maxHash = `${valuesHash}-${sql.length}`
  const chunks: { field: string, text: string, hash: string }[] = []
  let excess = size + maxHash.length - valuesHash.length - MAX_SQL_QUERY_SIZE + 1
  let offset = 0
  for (const { index, text, bytes } of columns) {
    if (excess <= 0) break

    let start = getSliceIndex(text, Math.max(0, Math.min(SLICE_SIZE - 1, bytes - excess)))
    values[index] = `'${text.slice(0, start)}'`
    excess -= bytes - utf8ByteLength(text.slice(0, start))

    const field = `"${fields[index]}"`
    const limit = Math.min(SLICE_SIZE, MAX_SQL_QUERY_SIZE - utf8ByteLength(update(field, '', maxHash, maxHash)) - 1)
    if (limit < 4) throw new Error('Row id or field name too large to split SQL statement')

    while (start < text.length) {
      const end = start + getSliceIndex(text.slice(start), limit)
      chunks.push({ field, text: text.slice(start, end), hash: `${valuesHash}-${offset + start + 1}` })
      start = end
    }
    offset += text.length + 1
  }

  if (excess > 0) throw new Error('Row too large to split SQL statement')

  const queries = [
    insert(chunks[0]!.hash),
    ...chunks.map((chunk, index) => update(chunk.field, chunk.text, chunk.hash, chunks[index + 1]?.hash || valuesHash)),
  ]
  return { queries, hash: valuesHash }
}

/**
 * Generate a safe index name following SQL naming conventions
 * Ensures name is within database limits (PostgreSQL 63 char limit)
 */
function generateIndexName(collection: ResolvedCollection, index: { name?: string, columns: string[] }): string {
  // Index names are unique per database, and can't be the name of a table
  const prefix = collection.tableName.slice(0, -collection.name.length)
  const name = index.name || `idx_${collection.name}_${index.columns.join('_')}`
  const base = prefix === DEFAULT_TABLE_PREFIX ? name : `${name}${prefix}`

  // Limit to 63 characters (PostgreSQL limit, most restrictive common limit)
  // SQLite allows 1024, D1 follows SQLite
  if (base.length > 63) {
    // Truncate and add hash to ensure uniqueness
    const hashSuffix = hash(base).slice(0, 8)
    return base.slice(0, 54) + '_' + hashSuffix
  }

  return base
}

/**
 * Generate CREATE INDEX statements for a collection
 * Returns array of SQL statements (one per index)
 */
export function generateCollectionIndexStatements(collection: ResolvedCollection): string[] {
  if (!collection.indexes || collection.indexes.length === 0) {
    return []
  }

  const statements: string[] = []

  for (const index of collection.indexes) {
    // Validate columns exist in schema
    const invalidColumns = index.columns.filter(column => !isIndexColumn(collection, column))

    if (invalidColumns.length > 0) {
      logger.warn(
        `Index references non-existent column(s) "${invalidColumns.join(', ')}" in collection "${collection.name}". Skipping this index.`,
      )
      continue
    }

    // Generate index name
    const indexName = generateIndexName(collection, index)

    // Quote column names for SQL safety
    const quotedColumns = index.columns.map(col => `"${col}"`).join(', ')

    // Build CREATE INDEX statement
    const uniqueKeyword = index.unique ? 'UNIQUE ' : ''
    const statement = `CREATE ${uniqueKeyword}INDEX IF NOT EXISTS ${indexName} ON ${collection.tableName} (${quotedColumns});`

    statements.push(statement)
  }

  return statements
}

// Convert a collection with Zod schema to SQL table definition
export function generateCollectionTableDefinition(collection: ResolvedCollection, opts: { drop?: boolean } = {}) {
  const sortedKeys = getOrderedSchemaKeys(collection.extendedSchema)
  const sqlFields = sortedKeys.map((key) => {
    if (key === 'id') return `${key} TEXT PRIMARY KEY`

    const property = describeProperty(collection.extendedSchema, key)

    let sqlType = property?.sqlType

    if (!sqlType) throw new Error(`Unsupported Zod type: ${property?.type}`)

    // Handle string length
    if (property.sqlType === 'VARCHAR' && property.maxLength) {
      sqlType += `(${property.maxLength})`
    }

    // Handle optional fields
    const constraints: string[] = [
      property?.nullable ? ' NULL' : '',
    ]

    // Handle default values
    if ('default' in property) {
      let defaultValue = typeof property.default === 'string'
        ? wrapWithSingleQuote(property.default)
        : property.default

      if (!(defaultValue instanceof Date) && typeof defaultValue === 'object') {
        defaultValue = wrapWithSingleQuote(JSON.stringify(defaultValue))
      }
      constraints.push(`DEFAULT ${defaultValue}`)
    }

    return `"${key}" ${sqlType}${constraints.join(' ')}`
  })

  // add __hash__ field for inserts
  sqlFields.push('"__hash__" TEXT UNIQUE')

  let definition = `CREATE TABLE IF NOT EXISTS ${collection.tableName} (${sqlFields.join(', ')});`

  if (opts.drop) {
    definition = `DROP TABLE IF EXISTS ${collection.tableName};\n${definition}`
  }

  // Add index statements
  const indexStatements = generateCollectionIndexStatements(collection)
  if (indexStatements.length > 0) {
    definition += '\n' + indexStatements.join('\n')
  }

  return definition
}

function wrapWithSingleQuote(value: string) {
  if (value.startsWith('`') && value.endsWith('`')) {
    value = value.slice(1, -1)
  }
  if (value.startsWith('\'') && value.endsWith('\'')) {
    return value
  }
  return `'${value}'`
}
