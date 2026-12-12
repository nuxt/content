import { defineNuxtConfig } from 'nuxt/config'

export default defineNuxtConfig({
  modules: ['@nuxt/content'],
  app: { baseURL: '/docs/' },
  compatibilityDate: '2025-09-03',
  nitro: {
    publicAssets: [{
      dir: './nitro-assets',
      baseURL: '/downloads/',
    }],
  },
})
