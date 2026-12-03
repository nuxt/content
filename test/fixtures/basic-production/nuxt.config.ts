import { defineNuxtConfig } from 'nuxt/config'

export default defineNuxtConfig({
  extends: ['../basic'],
  ssr: false,
  devtools: { enabled: false },
})
