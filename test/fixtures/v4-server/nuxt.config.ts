import MyModule from '../../../src/module'

export default defineNuxtConfig({
  modules: [
    MyModule,
  ],
  content: {
    compatibilityVersion: 4,
  },
  nitro: {
    // As for an installed module: Nitro doesn't auto-import in files under `node_modules`.
    imports: { exclude: [/\/src\/runtime\//] },
    prerender: { routes: ['/__nuxt_content-guide.txt'] },
  },
})
