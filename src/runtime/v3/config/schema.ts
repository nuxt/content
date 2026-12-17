import type { JsonSchema } from 'comark-content'
import type { $ZodTypes } from 'zod/v4/core'

// --- Minimal zod-compatible recording builder -------------------------------
// Only the shape needed to produce Comark's minimal JSON Schema is captured;
// refinements like `.url()`/`.editor()`/`.min()` are accepted and ignored.

interface ZNode {
  __zkind: string
  __zargs: unknown[]
  __zoptional?: boolean
  __zextend?: Record<string, unknown>
  __zpick?: string[]
  __zomit?: string[]
}

function wrapZ(data: ZNode): ZNode {
  return new Proxy(data, {
    get(target, key) {
      if (typeof key !== 'string' || key.startsWith('__z')) {
        return target[key as keyof ZNode]
      }
      // Every other access is a chained method returning a fresh (cloned) node,
      // so shared base schemas (e.g. `const Base = z.object(...)`) aren't mutated.
      return (...args: unknown[]): ZNode => {
        const next: ZNode = { ...target }
        switch (key) {
          case 'optional':
          case 'nullish':
          case 'nullable':
          case 'default':
            next.__zoptional = true
            break
          case 'extend':
            next.__zextend = { ...(target.__zextend ?? {}), ...(args[0] as Record<string, unknown> ?? {}) }
            break
          case 'pick':
            next.__zpick = Object.keys((args[0] as Record<string, unknown>) ?? {})
            break
          case 'omit':
            next.__zomit = Object.keys((args[0] as Record<string, unknown>) ?? {})
            break
          // default: a refinement/format helper (`.url()`, `.editor()`, …) with
          // no effect on the minimal schema — return the clone unchanged.
        }
        return wrapZ(next)
      }
    },
  })
}

export const zShim = new Proxy({} as Record<string, (...args: unknown[]) => ZNode>, {
  get: (_target, key) =>
    typeof key === 'string'
      ? (...args: unknown[]) => wrapZ({ __zkind: key, __zargs: args })
      : undefined,
})

/** Read Zod 4 definitions without loading a second copy of the project's Zod. */
function asNode(value: unknown): ZNode | undefined {
  if (!value || typeof value !== 'object') return
  if ('__zkind' in value) return value as ZNode
  if (!('_zod' in value)) return

  const { def, optin } = (value as $ZodTypes)._zod
  const node: ZNode = { __zkind: def.type, __zargs: [], __zoptional: !!optin }
  switch (def.type) {
    case 'optional':
    case 'default': {
      const inner = asNode(def.innerType)
      if (inner) return { ...inner, __zoptional: true }
      return
    }
    case 'object': return { ...node, __zargs: [def.shape] }
    case 'array': return { ...node, __zargs: [def.element] }
    case 'union': return { ...node, __zargs: [def.options] }
    case 'enum': return { ...node, __zargs: [def.entries] }
    case 'literal': return { ...node, __zargs: [def.values] }
  }
  return node
}

/**
 * Fields v3 injects into every `page` collection's schema. Rendered in Comark's
 * minimal JSON Schema (no `default`/`anyOf`/`additionalProperties`); `path` is
 * left out because Comark exposes it as a top-level column, not a `data` field.
 */
const PAGE_DEFAULT_PROPERTIES: Record<string, JsonSchema> = {
  title: { type: 'string' },
  description: { type: 'string' },
  // A union (like `navigation` below) keeps `seo` a single JSON column while still
  // typing `seo.title`/`seo.description` as v3 did.
  seo: {
    type: ['object', 'null'],
    properties: {
      title: { type: 'string' },
      description: { type: 'string' },
    },
  },
  // Keep this a union, not a pure object. Comark only hoists nested fields into
  // `data.parent.child` columns when a property is a single `object` type; a union
  // stays one JSON column. That is what v3 did (`navigation` was a JSON field), and
  // it is the only way both `navigation: false` and `navigation.title` survive the
  // index — a pure object would flatten the title and drop the boolean.
  navigation: {
    type: ['boolean', 'object'],
    properties: {
      title: { type: 'string' },
      description: { type: 'string' },
      icon: { type: 'string' },
    },
  },
}
const PAGE_DEFAULT_REQUIRED = ['title', 'description']

/** Merge the collection schema over the default `page` fields. */
export function withPageDefaults(schema: JsonSchema | undefined): JsonSchema {
  return {
    type: 'object',
    properties: { ...PAGE_DEFAULT_PROPERTIES, ...(schema?.properties ?? {}) },
    required: [...new Set([...PAGE_DEFAULT_REQUIRED, ...(schema?.required ?? [])])],
  }
}

/**
 * Convert a collection schema into Comark's minimal JSON Schema.
 *
 * v3 configs either import `z` from `@nuxt/content` (the recording shim) or from
 * the `zod` package itself. Both have to produce columns, otherwise a query for
 * a declared field (`order('date')`) hits a table that never got the column.
 */
export function toComarkSchema(schema: unknown): FieldSchema | undefined {
  const node = asNode(schema)
  if (node) return resolveSchema(node)
}

type FieldSchema = JsonSchema & { enum?: unknown[] }

function resolveSchema(node: ZNode): FieldSchema {
  const [arg] = node.__zargs
  switch (node.__zkind) {
    case 'object':
      return objectSchema(node)
    case 'array':
      return { type: 'array', items: toComarkSchema(arg) ?? {} }
    case 'union': {
      const types = new Set<string>()
      const literals: unknown[] = []
      const schema: FieldSchema = {}
      for (const option of arg as unknown[]) {
        const field = toComarkSchema(option)
        if (!field?.type) return {}
        for (const type of [field.type].flat()) {
          if (type === 'string' && field.enum) literals.push(...field.enum)
          else types.add(type)
        }
        if (field.properties) {
          schema.properties = field.properties
          schema.required = field.required
        }
        if (field.items) schema.items = field.items
      }
      // Put the literal branch first so the v3 hook never replaces a nested string.
      if (literals.length && !types.has('string')) {
        return { ...schema, type: ['string', ...types], enum: literals }
      }
      return { ...schema, type: [...types] }
    }
    case 'number':
      return { type: 'number' }
    case 'boolean':
      return { type: 'boolean' }
    case 'record':
      return { type: 'object' }
    case 'enum':
      return { type: 'string', enum: Object.values(arg as object) }
    case 'literal':
      return { type: 'string', enum: [arg].flat() }
    case 'string':
      return { type: 'string' }
    default:
      return {}
  }
}

function objectSchema(node: ZNode): JsonSchema {
  let shape: Record<string, unknown> = { ...(node.__zargs[0] as Record<string, unknown> ?? {}), ...(node.__zextend ?? {}) }
  if (node.__zpick) {
    shape = Object.fromEntries(Object.entries(shape).filter(([key]) => node.__zpick!.includes(key)))
  }
  if (node.__zomit) {
    shape = Object.fromEntries(Object.entries(shape).filter(([key]) => !node.__zomit!.includes(key)))
  }

  const properties: Record<string, JsonSchema> = {}
  const required: string[] = []
  for (const [key, field] of Object.entries(shape)) {
    const child = asNode(field)
    if (!child) {
      continue
    }
    properties[key] = resolveSchema(child)
    if (!child.__zoptional) {
      required.push(key)
    }
  }

  const schema: JsonSchema = { type: 'object', properties }
  if (required.length) {
    schema.required = required
  }
  return schema
}
