import type { ComarkPlugin } from 'comark'
import type { ShikiCoreOptions } from '@comark/plugin-shiki/core'

type Theme = NonNullable<ShikiCoreOptions['themes']['light']>
type Language = ShikiCoreOptions['languages'][number]
type Loader<T> = () => Promise<T | { default: T }>

export interface HighlightLoaders {
  themes: { light?: Loader<Theme>, dark?: Loader<Theme> }
  langs: Loader<Language>[]
}

async function load<T>(loader: Loader<T>): Promise<T> {
  const mod = await loader()
  return (mod && typeof mod === 'object' && 'default' in mod ? mod.default : mod) as T
}

/**
 * Comark plugin highlighting code blocks with Shiki. `@comark/plugin-shiki`, themes and
 * languages are only loaded once a document with a code block is parsed.
 */
export function createHighlightPlugin(loaders: HighlightLoaders): ComarkPlugin {
  let setup: Promise<{ highlightCodeBlocks: typeof import('@comark/plugin-shiki/core').highlightCodeBlocks, options: ShikiCoreOptions }> | undefined

  const resolveSetup = async () => {
    const [{ highlightCodeBlocks }, light, dark, ...languages] = await Promise.all([
      // `/core` has no default themes or languages, so only the configured ones are bundled.
      import('@comark/plugin-shiki/core'),
      loaders.themes.light ? load(loaders.themes.light) : undefined,
      loaders.themes.dark ? load(loaders.themes.dark) : undefined,
      ...loaders.langs.map(load),
    ])
    const options: ShikiCoreOptions = {
      themes: { light, dark },
      languages: languages as Language[],
    }
    return { highlightCodeBlocks, options }
  }

  return {
    name: 'shiki',
    async post(state) {
      setup ??= resolveSetup().catch((error) => {
        setup = undefined
        throw error
      })
      const { highlightCodeBlocks, options } = await setup
      state.tree = await highlightCodeBlocks(state.tree, options)
    },
  }
}
