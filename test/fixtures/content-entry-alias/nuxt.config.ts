import MyModule from '../../../src/module'

export default defineNuxtConfig({
  extends: ['./layer'],
  modules: [
    MyModule,
  ],
  content: {
    compatibilityVersion: 4,
    mode: 'server-only',
  },
  nitro: {
    // As for an installed module: Nitro doesn't auto-import in files under `node_modules`.
    imports: { exclude: [/\/src\/runtime\//] },
  },
})
