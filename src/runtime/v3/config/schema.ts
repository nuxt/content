import type { JsonSchema } from 'comark-content'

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

function isZNode(value: unknown): value is ZNode {
  return !!value && typeof value === 'object' && '__zkind' in value
}

function isZodObject(value: unknown): value is ZodObject {
  const type = (value as { _def?: { type?: string } } | null)?._def?.type
  return type === 'object' && !!value && typeof (value as ZodObject).shape === 'object'
}

/** Minimal conversion of a real zod object — enough to name the index columns. */
function zodObjectSchema(schema: ZodObject): JsonSchema {
  const properties: Record<string, JsonSchema> = {}
  const required: string[] = []
  for (const [key, field] of Object.entries(schema.shape)) {
    properties[key] = zodFieldSchema(field)
    if (!field.isOptional?.()) required.push(key)
  }
  return { type: 'object', properties, ...(required.length ? { required } : {}) }
}

function zodFieldSchema(field: ZodField): JsonSchema {
  const type = (field as { _def?: { type?: string } })._def?.type
  if (type === 'object' && field.shape) return zodObjectSchema(field as ZodObject)
  if (type === 'array') return { type: 'array', items: field.element ? zodFieldSchema(field.element) : {} }
  if (type === 'number') return { type: 'number' }
  if (type === 'boolean') return { type: 'boolean' }
  if (type === 'string' || type === 'enum' || type === 'literal') return { type: 'string' }
  return {}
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
export function toComarkSchema(schema: unknown): JsonSchema | undefined {
  if (isZNode(schema)) return resolveSchema(schema)
  if (isZodObject(schema)) return zodObjectSchema(schema)
  return undefined
}

interface ZodObject {
  shape: Record<string, ZodField>
}

interface ZodField {
  shape?: Record<string, ZodField>
  element?: ZodField
  isOptional?: () => boolean
}

function resolveSchema(node: ZNode): JsonSchema {
  switch (node.__zkind) {
    case 'object':
      return objectSchema(node)
    case 'array':
      return { type: 'array', items: isZNode(node.__zargs[0]) ? resolveSchema(node.__zargs[0]) : {} }
    case 'number':
      return { type: 'number' }
    case 'boolean':
      return { type: 'boolean' }
    case 'record':
      return { type: 'object' }
    case 'string':
    case 'enum':
    case 'literal':
      return { type: 'string' }
    default:
      // union/intersection/any/unknown/… — leave the type open.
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
  for (const [key, child] of Object.entries(shape)) {
    if (!isZNode(child)) {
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
