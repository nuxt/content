export default defineNuxtConfig({
  extends: ['../live'],
  routeRules: { '/**': { isr: 300 } },
})
