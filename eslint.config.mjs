// @ts-check
import { createConfigForNuxt } from '@nuxt/eslint-config/flat'

// The layers of `src` (see AGENTS.md): a file only imports from its own layer and the ones under it.
const layers = {
  v3: { regex: '(^|/)v3(/|$)', message: 'Only `src/module.ts`, `src/build/v3.ts` and `src/runtime/v3` know the v3 compatibility layer.' },
  build: { regex: '^(\\.\\./)+(build/|module$|types$)', message: 'Runtime files are shipped on their own: they can\'t import build-time code.' },
  runtime: { regex: 'runtime/(app|server|utils|sources|database|plugins)/', message: 'Build-time code only imports `src/runtime/shared`, and resolves other runtime files by path.' },
  app: { regex: '^(\\.\\./)+app/', message: 'Server files can\'t import app files: share code through `shared`.' },
  server: { regex: '^(\\.\\./)+server/|^#content/server', message: 'App files can\'t import server files: share code through `shared`.' },
  framework: { regex: '^(#app|#imports|#content/|@nuxt/|nuxt|@vue/|vue|h3|nitro)', message: '`shared` and `utils` are plain TypeScript: no Nuxt, Vue or Nitro.' },
}
/** @type {(files: string[], restricted: (keyof typeof layers)[], ignores?: string[]) => import('eslint').Linter.Config} */
const boundary = (files, restricted, ignores = []) => ({
  files,
  ignores,
  rules: { 'no-restricted-imports': ['error', { patterns: restricted.map(layer => layers[layer]) }] },
})

// Run `npx @eslint/config-inspector` to inspect the resolved config interactively
export default createConfigForNuxt({
  features: {
    // Rules for module authors
    tooling: true,
    // Rules for formatting
    stylistic: true,
  },
  dirs: {
    src: [
      './playground',
      './examples/v3-multi-source',
      './examples/v3-layers',
      './examples/v3-layers/layer/app',
      './examples/hybrid-v3-compatibility/app',
      './examples/hybrid-v4-pure/app',
      './test/fixtures/cache-tags/app',
      './test/fixtures/components',
      './test/fixtures/layer-sources/app',
      './test/fixtures/ui',
    ],
  },
})
  .append(
    {
      rules: {
        '@typescript-eslint/no-explicit-any': 'off',
      },
    },
    {
      // Playground components are short demo names used as markdown tags (`::bundled`).
      files: ['playground/**/*.vue'],
      rules: {
        'vue/multi-word-component-names': 'off',
      },
    },
    boundary(['src/build/**', 'src/types.ts'], ['v3', 'runtime'], ['src/build/v3.ts']),
    boundary(['src/runtime/{shared,utils,sources,database,plugins}/**'], ['v3', 'build', 'app', 'server', 'framework']),
    boundary(['src/runtime/server/**'], ['v3', 'build', 'app']),
    boundary(['src/runtime/app/**'], ['v3', 'build', 'server']),
    boundary(['src/runtime/v3/config/**'], ['build', 'app', 'server']),
    boundary(['src/runtime/v3/shared/**'], ['build', 'app', 'server', 'framework']),
    boundary(['src/runtime/v3/server/**'], ['build', 'app']),
    boundary(['src/runtime/v3/app/**'], ['build', 'server']),
    {
      // Upstream v3 starters, fetched as-is so the compatibility tests run the real configs.
      ignores: [
        './examples/basic/**',
        './examples/blog/**',
        './examples/i18n/**',
        './examples/ui/**',
      ],
    },
  )
