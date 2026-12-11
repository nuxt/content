import MyModule from '../../../src/module'

export default defineNuxtConfig({
  modules: [
    MyModule,
  ],
  // As for an installed module: Nuxt doesn't auto-import in files under `node_modules`.
  imports: { transform: { exclude: [/[\\/]src[\\/]runtime[\\/]/] } },
  content: {
    compatibilityVersion: 4,
    cacheTags: true,
  },
  // ISR serves `/<page>/_payload.json` at runtime.
  routeRules: { '/**': { isr: true } },
  experimental: { payloadExtraction: true },
  nitro: {
    preset: 'vercel',
    // As for an installed module: Nitro doesn't auto-import in files under `node_modules`.
    imports: { exclude: [/\/src\/runtime\//] },
  },
})
