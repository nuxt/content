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
    addTypeTemplate({ filename: 'content/server-hooks.d.ts', getContents: serverHooksTypesTemplate }).dst,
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
    let manifest: Manifest
    try {
      if (reads) {
        manifest = (await reads.get(instance.name)!).manifest
      }
      else {
        await instance.init({ ignoreCache: true })
        manifest = await instance.manifest()
      }
    }
    catch (error) {
      logger.warn(`Could not read content of \`${instance.name}\` to generate types, using its declared schema instead:`, (error as Error).message)
      const schema = declaredSchema?.(instance.name) ?? { type: 'object', properties: {} }
      manifest = { sources: [instance.name], items: {}, time: 0, schemas: { [instance.name]: schema } }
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

function serverHooksTypesTemplate() {
  return `import type { NuxtRequestEvent } from 'nuxt/schema'
import type { ServerHookResult } from 'nuxt/server'

declare module 'nuxt/schema' {
  interface NuxtServerHooks {
    /** Called before the \`vercel\` preset attaches a response's cache tags. Edit \`tags\` in place. */
    'content:cache-tags': (tags: string[], extra: { event: NuxtRequestEvent }) => ServerHookResult
    /** Called with the page routes the \`vercel\` preset adds to \`refresh().urls.warm\` for the instance \`name\`, before it adds their payloads. Filter or remap \`routes\` in place. */
    'content:warm-routes': (routes: string[], extra: { name: string }) => ServerHookResult
  }
}

export {}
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
/** Resolved \`experimental.payloadExtraction\`: ISR and cached routes serve their payload as \`_payload.json\`. */
readonly payloadExtraction: boolean
}
}
}

export {}
`
}
