export default defineNuxtConfig({
  // From `node_modules`, so Nuxt scans the module's `dist/runtime` as it does for an installed module.
  modules: ['@nuxt/content'],
  content: { cacheTags: { header: 'cache-tag' } },
})
