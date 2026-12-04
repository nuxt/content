export default defineNuxtConfig({
  modules: ['@nuxt/content'],
  devtools: { enabled: true },
  content: {
    // Pure v4: use the `content` instance directly, without the v3 query composables.
    compatibilityVersion: 4,
  },
  compatibilityDate: 'latest',
})
