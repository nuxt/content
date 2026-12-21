import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createContent, generateSourceTypes, type JsonSchema } from 'comark-content'
import { describe, it, expect, vi } from 'vitest'
import { resolveContentConfigs, setupV3 } from '../../../src/build/v3'
import { createProject } from './project'

// `setupV3()` registers components and imports, which need a running Nuxt.
vi.mock('@nuxt/kit', async importOriginal => ({
  ...await importOriginal<typeof import('@nuxt/kit')>(),
  addComponent: vi.fn(),
  addImports: vi.fn(),
  addServerImports: vi.fn(),
}))

const resolve = (...paths: string[]) => join('/module', ...paths)

describe('resolveContentConfigs', () => {
  it('lists the `content.config.ts` of every layer, lowest priority first', async () => {
    const { nuxt, rootDir } = await createProject(['content.config.ts', 'layer/content.config.ts'])
    expect(resolveContentConfigs(nuxt)).toEqual([join(rootDir, 'layer/content.config.ts'), join(rootDir, 'content.config.ts')])
  })
})

describe.each(['zod', '@nuxt/content'])('collection types from %s', (from) => {
  async function generate(fields: string) {
    const { nuxt, rootDir } = await createProject([])
    const module = from === 'zod' ? fileURLToPath(import.meta.resolve('zod')) : from
    writeFileSync(join(rootDir, 'content.config.ts'), `
      import { z } from ${JSON.stringify(module)}
      const Button = z.object({ label: z.string(), alt: z.string().optional() })
      const schema = z.object({ ${fields} })
      export default { collections: { docs: { type: 'data', source: '**', schema } } }
    `)
    const { typegen } = setupV3(nuxt, resolve, {})
    const schema: JsonSchema = JSON.parse(JSON.stringify(typegen.declaredSchema('docs')))
    const source = { parsed: true as const, snapshot: () => ({ items: [], time: 0 }), schema }
    const content = createContent('docs', { source })
    return generateSourceTypes({ ...content, hooks: typegen.hooks(content.hooks) })
  }

  it('generates optional collection fields', async () => {
    const types = await generate(`
      badge: z.union([z.string(), Button]).optional(),
      links: z.array(Button).optional(),
      breakLine: z.boolean().optional(),
      framework: z.enum(['nuxt', 'vue']).optional(),
      action: z.union([z.literal('back'), Button]),
    `)
    expect(types).toContain(`export interface DocsData {
  badge?: string | {
    label: string;
    alt?: string;
  };
  links?: Array<{
    label: string;
    alt?: string;
  }>;
  breakLine?: boolean;
  framework?: "nuxt" | "vue";
  action: "back" | {
    label: string;
    alt?: string;
  };
}`)
    expect(types).toContain(`'data.framework'?: "nuxt" | "vue";`)
  })

  it('keeps object and array alternatives separate', async () => {
    const types = await generate(`
      item: z.union([z.object({ a: z.string() }), z.object({ b: z.number().optional() })]),
      values: z.union([z.array(z.string()), z.array(z.number())]),
    `)
    expect(types).toContain(`item: {
    a: string;
  } | {
    b?: number;
  };`)
    expect(types).toContain(`'data.item': {`)
    expect(types).toContain('values: Array<string> | Array<number>;')
  })

  it('keeps non-string literals alongside unrestricted strings', async () => {
    const types = await generate('value: z.union([z.literal(1), z.string(), z.literal(false)])')
    expect(types).toContain('value: 1 | string | false;')
  })

  it('preserves bigint and undefined literals through serialization', async () => {
    const types = await generate('id: z.literal(1n), missing: z.literal(undefined).optional()')
    expect(types).toContain('id: 1n;')
    expect(types).toContain('missing?: undefined;')
  })
})

describe('setupV3', () => {
  it('builds the server entry from the `content.config.ts` files', async () => {
    const { nuxt } = await createProject(['content.config.ts'])
    expect(setupV3(nuxt, resolve, {}).serverEntry).toBe('/module/runtime/v3/server/entries/config')
  })

  it('leaves the server entry to a layer\'s `server/content.ts` over the project\'s `content.config.ts`', async () => {
    const { nuxt, rootDir } = await createProject(['content.config.ts', 'layer/server/content.ts'])
    expect(setupV3(nuxt, resolve, { serverEntry: join(rootDir, 'layer/server/content') }).serverEntry).toBeUndefined()
  })

  it('reads the `content/` directory without a `content.config.ts`', async () => {
    const { nuxt } = await createProject([])
    expect(setupV3(nuxt, resolve, {}).serverEntry).toBe('/module/runtime/v3/server/entries/default')
  })

  it('points `@nuxt/content/server` at the `createNuxtContent()` that adds the v3 plugins', async () => {
    const { nuxt } = await createProject([])
    expect(setupV3(nuxt, resolve, {}).alias).toEqual({ '@nuxt/content/server': '/module/runtime/v3/server/content' })
  })
})
