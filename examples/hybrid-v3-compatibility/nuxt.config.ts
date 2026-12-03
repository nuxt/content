export default defineNuxtConfig({
  modules: ['@nuxt/content'],
  devtools: { enabled: true },
  content: {
    // Expose the Content v3 API (`queryCollection`, `queryCollectionNavigation`, …).
    // Browser navigations query the prerendered snapshot locally (SQLite WASM), as in v3.
    compatibilityVersion: 3,
  },
  compatibilityDate: 'latest',
})
