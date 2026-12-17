import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { comarkContent, generateSourceTypes } from 'comark-content'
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

describe('setupV3', () => {
  it.each(['zod', '@nuxt/content'])('generates optional collection fields from %s', async (from) => {
    const { nuxt, rootDir } = await createProject([])
    const module = from === 'zod' ? fileURLToPath(import.meta.resolve('zod')) : from
    writeFileSync(join(rootDir, 'content.config.ts'), `
      import { z } from ${JSON.stringify(module)}
      const Button = z.object({ label: z.string(), alt: z.string().optional() })
      const schema = z.object({
        badge: z.union([z.string(), Button]).optional(),
        links: z.array(Button).optional(),
        breakLine: z.boolean().optional(),
        framework: z.enum(['nuxt', 'vue']).optional(),
        action: z.union([z.literal('back'), Button]),
      })
      export default { collections: { docs: { type: 'data', source: '**', schema } } }
    `)
    const { typegen } = setupV3(nuxt, resolve, {})
    const source = { parsed: true as const, snapshot: () => ({ items: [], time: 0 }), schema: typegen.declaredSchema('docs') }
    const content = comarkContent('docs', { source })
    const types = await generateSourceTypes({ ...content, hooks: typegen.hooks(content.hooks) })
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
