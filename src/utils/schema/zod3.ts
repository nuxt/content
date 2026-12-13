import { zodToJsonSchema } from 'zod-to-json-schema'
import { createDefu } from 'defu'
import type { z as zod } from 'zod'
import type { Draft07 } from '../../types'

export { z } from './zod'

const defu = createDefu((obj, key, value) => {
  if (Array.isArray(obj[key]) && Array.isArray(value)) {
    obj[key] = value
    return true
  }
})

export function toJSONSchema(_schema: unknown, name: string): Draft07 {
  const schema = _schema as zod.ZodSchema
  const jsonSchema = zodToJsonSchema(schema, { name, $refStrategy: 'none', dateStrategy: 'format:date' }) as Draft07
  const jsonSchemaWithEditorMeta = zodToJsonSchema(
    schema,
    {
      name,
      $refStrategy: 'none',
      dateStrategy: 'format:date',
      // Use `postProcess` rather than `override` so that the node is fully converted
      // (including nested properties / array items) before editor metadata is attached.
      postProcess: (jsonSchema, _def) => {
        const def = _def as unknown as Record<string, unknown>
        if (!jsonSchema) {
          return jsonSchema
        }
        if (def.editor) {
          return { ...jsonSchema, $content: { editor: def.editor } } as never
        }
        if (def.$content) {
          return { ...jsonSchema, $content: def.$content } as never
        }

        return jsonSchema
      },
    }) as Draft07

  return defu(jsonSchema, jsonSchemaWithEditorMeta)
}
