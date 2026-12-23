import { existsSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { addComponent, addComponentsDir, addImports, addServerImports, useLogger, type Resolver } from '@nuxt/kit'
import type { AnyComarkContent, ContentPlugin, TypegenFieldContext } from 'comark-content'
import defu from 'defu'
import type { Nuxt } from 'nuxt/schema'
import type { ContentSurface } from '../runtime/shared/instances'
import { resolveContentConfigCollections } from '../runtime/v3/config/evaluate'
import type { FieldSchema } from '../runtime/v3/config/schema'
import type { ResolvedContentCollections } from '../runtime/v3/config/types'
import { serverPlugins } from '../runtime/v3/server/content-plugins'
import { LAZY_COMPONENT_FILE_RE } from './components'
import type { TypegenOptions } from './typegen'

const logger = useLogger('@nuxt/content')

const COMPOSABLES = ['queryCollection', 'queryCollectionNavigation', 'queryCollectionItemSurroundings', 'queryCollectionSearchSections']

/**
 * The Content v3 compatibility layer: `content.config.ts` collections, the `queryCollection*` composables and the deprecated `<ContentRenderer>` and `<MDC>`.
 * `project` holds the project's own entry files: a `server/content.ts` replaces the `content.config.ts` files, and an `app/content.ts` or `app/content.worker.ts` isn't used.
 */
export function setupV3(nuxt: Nuxt, resolve: Resolver['resolve'], project: { serverEntry?: string, appEntry?: string, workerEntry?: string }) {
  for (const file of [project.appEntry && 'app/content.ts', project.workerEntry && 'app/content.worker.ts'].filter(Boolean)) {
    logger.warn(`\`${file}\` is only used with \`compatibilityVersion: 4\`, ignoring it.`)
  }
  const configPaths = project.serverEntry ? [] : resolveContentConfigs(nuxt)
  // Evaluated here (not at runtime) so configs may use build-time APIs such as `useNuxt()`.
  const collections: ResolvedContentCollections = Object.assign({}, ...configPaths.map(path => resolveContentConfigCollections(path)))

  // The package export targets `dist/runtime/*.js`, which a stubbed build doesn't emit.
  nuxt.options.nitro.alias = defu(nuxt.options.nitro.alias, {
    '@nuxt/content/v3/server': resolve('./runtime/v3/server/composables'),
  })
  // Only the v3 browser plugins load sqlite-wasm.
  nuxt.options.vite.optimizeDeps = defu(nuxt.options.vite.optimizeDeps, {
    exclude: ['@sqlite.org/sqlite-wasm'],
  })

  const layers = nuxt.options._layers
  for (const [index, layer] of [...layers].reverse().entries()) {
    const path = join(layer.config.srcDir, 'components/content')
    if (statSync(path, { throwIfNoEntry: false })?.isDirectory()) {
      addComponentsDir({
        path,
        // Nuxt deduplicates names before the template runs, with priorities 1 through N for regular directories.
        priority: layers.length + index + 1,
        pathPrefix: false,
        prefix: '',
        extendComponent(component) {
          const { filePath, pascalName } = component
          const contentName = LAZY_COMPONENT_FILE_RE.test(filePath) ? pascalName.replace(/Lazy$/, '') : pascalName
          component.meta = { ...component.meta, contentName }
        },
      }, { prepend: true })
    }
  }

  // Extend the filtered map after setupComponents has registered it.
  nuxt.hook('modules:done', () => {
    nuxt.options.alias['#content/components'] = resolve('./runtime/v3/app/component-map')
  })

  addComponent({ name: 'MDC', filePath: resolve('./runtime/v3/app/components/MDC') })
  addComponent({
    name: 'ContentRenderer',
    filePath: resolve('./runtime/v3/app/components/ContentRenderer'),
    // Rendered as the JSDoc of the generated component types, so editors flag `<ContentRenderer>`.
    meta: { description: '@deprecated Use `<ContentDocument>` instead.' },
  })
  addImports([...COMPOSABLES, 'useSearchCollection'].map(name => ({ name, from: resolve('./runtime/v3/app/composables') })))
  addServerImports(COMPOSABLES.map(name => ({ name, from: resolve('./runtime/v3/server/composables') })))

  return {
    /** The server `content` of a project without a `server/content.ts`: its `content.config.ts` collections, or the `content/` directory. */
    serverEntry: project.serverEntry ? undefined : resolve(`./runtime/v3/server/entries/${configPaths.length ? 'config' : 'default'}`),
    /** The app `content`: as in v3, the browser queries its own instances. */
    appEntry: resolve('./runtime/v3/app/entry'),
    /** The `createNuxtContent()` a `server/content.ts` imports, with the v3 plugins. */
    alias: { '@nuxt/content/server': resolve('./runtime/v3/server/content') },
    /** `import.meta.*` values the v3 server entry reads. */
    defines: { 'import.meta.content.collections': collections },
    /** The v3 plugins for the module's own instance, unless `createNuxtContent()` already installed them with a shared database. */
    modulePlugins: (content: ContentSurface): ContentPlugin<any>[] => 'query' in content ? [] : serverPlugins(),
    typegen: {
      declaredSchema: name => collections[name]?.schema,
      hooks: withV3FieldTypes,
      contentMeta: `/** Collections resolved at build time from the v3 \`content.config.ts\` of every layer. */\nreadonly collections: import('@nuxt/content/v3').ResolvedContentCollections\n`,
    } satisfies TypegenOptions,
  }
}

/** The v3 `content.config.ts` of every layer, lowest priority first, so a later config overrides the collections of the same name. */
export function resolveContentConfigs(nuxt: Nuxt): string[] {
  return [...nuxt.options._layers]
    .reverse()
    .map(layer => join(layer.config.rootDir, 'content.config.ts'))
    .filter((path, index, paths) => existsSync(path) && paths.indexOf(path) === index)
}

/** `compatibilityVersion: 4` doesn't read the `content.config.ts` files: say which ones are ignored. */
export function warnIgnoredContentConfigs(nuxt: Nuxt) {
  const configs = resolveContentConfigs(nuxt)
  if (configs.length) {
    logger.warn(`\`content.config.ts\` is ignored with \`content.compatibilityVersion: 4\`, declare its sources in \`server/content.ts\`: ${configs.map(path => `\`${path}\``).join(', ')}`)
  }
}

// Comark shares one shape per type, so render each union branch independently.
function renderBranch(schema: FieldSchema, depth: number): string {
  if (schema.v3Literals) return schema.v3Literals.join(' | ') || 'never'
  if (schema.anyOf) return schema.anyOf.map(branch => renderBranch(branch, depth)).join(' | ') || 'never'
  if (schema.type === 'array') return `Array<${renderBranch(schema.items ?? {}, depth)}>`
  if (schema.type === 'object') {
    const entries = Object.entries(schema.properties ?? {})
    if (!entries.length) return 'Record<string, unknown>'
    const pad = '  '.repeat(depth)
    const fields = entries.map(([key, field]) => {
      const name = /^[A-Z_$][\w$]*$/i.test(key) ? key : JSON.stringify(key)
      const optional = schema.required?.includes(key) ? '' : '?'
      return `${pad}  ${name}${optional}: ${renderBranch(field, depth + 1)};`
    })
    return `{\n${fields.join('\n')}\n${pad}}`
  }
  return typeof schema.type === 'string' ? schema.type : 'unknown'
}

function withV3FieldTypes(hooks: AnyComarkContent['hooks']): AnyComarkContent['hooks'] {
  return {
    ...hooks,
    callHook: async (name: string, ...args: unknown[]) => {
      await (hooks.callHook as (name: string, ...args: unknown[]) => Promise<unknown>)(name, ...args)
      if (name !== 'typegen:field') return
      const ctx = args[0] as TypegenFieldContext
      const schema: FieldSchema = ctx.schema
      if (schema.anyOf || schema.v3Literals) ctx.type = renderBranch(schema, ctx.path.length)
      // v3 allows extra keys like `seo.ogImage`.
      if (ctx.path.length === 1 && (ctx.path[0] === 'seo' || ctx.path[0] === 'data.seo')) {
        ctx.type = `(${ctx.type}) & Record<string, any>`
      }
    },
  } as AnyComarkContent['hooks']
}
