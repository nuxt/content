export default defineNuxtConfig({
  // From `node_modules`, so Nuxt scans the module's `dist/runtime` as it does for an installed module.
  modules: ['@nuxt/content'],
  // Tags responses through Vercel's request context, which the test stubs.
  nitro: { preset: 'vercel' },
})
