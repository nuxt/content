import { addTypeTemplate, useLogger } from '@nuxt/kit'
import { generateSourceTypes } from 'comark-content'
import type { AnyComarkContent, JsonSchema, Manifest } from 'comark-content'
import defu from 'defu'
import type { Nuxt } from 'nuxt/schema'
import { instancesOf, type ContentSurface } from '../runtime/shared/instances'
import type { ContentReader } from './content'

const logger = useLogger('@nuxt/content')

export interface TypegenOptions {
  /** On build, the content already read from every instance. */
  readContent?: ContentReader
  /** The schema an instance declares, used when its source can't be read. */
  declaredSchema?: (name: string) => JsonSchema | undefined
  /** Wraps the hooks of every instance, to adjust the generated field types. */
  hooks?: (hooks: AnyComarkContent['hooks']) => AnyComarkContent['hooks']
  /** Members added to the type of `import.meta.content`, for values only this build defines. */
  contentMeta?: string
}

/** Register the module's type templates and the `ContentRegistry` augmentation generated from `content`. */
export function setupTypes(nuxt: Nuxt, content: ContentSurface, options: TypegenOptions) {
  const include = [
    addTypeTemplate({ filename: 'content/import-meta.d.ts', getContents: () => importMetaTypesTemplate(options.contentMeta) }).dst,
    addTypeTemplate({ filename: 'content/highlight.d.ts', getContents: highlightTypesTemplate }).dst,
    addTypeTemplate({ filename: 'content/aliases.d.ts', getContents: aliasTypesTemplate }).dst,
  ]

  nuxt.options.typescript = defu(nuxt.options.typescript, { tsConfig: { include } })
  // The types augment `comark-content`, which the project can't resolve on its own with pnpm.
  nuxt.options.typescript.hoist ||= []
  nuxt.options.typescript.hoist.push('comark-content')

  const types = addTypeTemplate({ filename: 'content/types.d.ts', getContents: () => generateContentTypes(content, options) }).dst
  nuxt.options.nitro.typescript = defu(nuxt.options.nitro.typescript, { tsConfig: { include: [...include, types] } })
}

/**
 * Generate the `ContentRegistry` augmentation.
 * An unreadable source, such as a layer's missing `content/`, falls back to its declared schema instead of dropping every type.
 */
async function generateContentTypes(content: ContentSurface, { readContent, declaredSchema, hooks: wrapHooks = hooks => hooks }: TypegenOptions): Promise<string> {
  const reads = await readContent?.()
  const instances = await Promise.all(instancesOf(content).map(async (instance) => {
    const declared = (schema = declaredSchema?.(instance.name) ?? { type: 'object', properties: {} }): Manifest =>
      ({ sources: [instance.name], items: {}, time: 0, schemas: { [instance.name]: schema } })
    let manifest: Manifest
    try {
      const source = instance.getSource()
      // A source following a branch is only read at its commit on the servers, so `nuxi prepare` and the build ask nothing of its forge.
      if (source?.resolveRef) {
        manifest = declared(source.schema)
      }
      else if (reads) {
        manifest = (await reads.get(instance.name)!).manifest
      }
      else {
        await instance.init({ ignoreCache: true })
        manifest = await instance.manifest()
      }
    }
    catch (error) {
      logger.warn(`Could not read content of \`${instance.name}\` to generate types, using its declared schema instead:`, (error as Error).message)
      manifest = declared()
    }
    // Already initialized above; `generateSourceTypes` would otherwise re-init.
    return { name: instance.name, hooks: wrapHooks(instance.hooks), init: async () => {}, manifest: async () => manifest } as unknown as AnyComarkContent
  }))

  try {
    return await generateSourceTypes(instances)
  }
  catch (error) {
    logger.warn('Could not generate content types:', (error as Error).message)
    return '// generateSourceTypes failed\nexport {}\n'
  }
}

function highlightTypesTemplate() {
  return `declare module '#content/highlight' {
  export const highlight: import('comark').ComarkPlugin | undefined
}
`
}

/** Fallback types of the module's Nitro aliases, for the app tsconfig, which doesn't map them to their files. */
function aliasTypesTemplate() {
  return `declare module '#content/server' {
  export const content: unknown
}

declare module '#content/storage' {
  export function useStorage(base: string): { getItem: (key: string) => Promise<unknown> }
}
`
}

function importMetaTypesTemplate(contentMeta = '') {
  return `declare global {
interface ImportMeta {
/** Nuxt project root directory. Use this to resolve paths relative to the project root in your content configuration. */
readonly rootDir: string
readonly content: {
/** Resolved \`content.compatibilityVersion\`. With \`3\`, v3 query/search composables are enabled and sql-query + FTS plugins are injected into the Content instance. */
readonly compatibilityVersion: 3 | 4
/** Names of the content instances, defined for \`app/content.ts\` and \`app/content.worker.ts\` in the app build. */
readonly sources: string[]
${contentMeta}/** Resolved \`content.build.markdown.highlight\` options, \`false\` when highlighting is disabled. */
readonly highlight: false | { themes: { light?: string, dark?: string }, langs: string[] }
/** Resolved \`content.build.markdown.toc\` options. */
readonly toc: { depth: number, searchDepth: number }
/** Heading tags that link to themselves, resolved from \`content.renderer.anchorLinks\`. */
readonly anchorLinks: string[]
}
}
}

export {}
`
}
