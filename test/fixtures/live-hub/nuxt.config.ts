export default defineNuxtConfig({
  extends: ['../live'],
  // A catch-all ISR, as sites deployed on Vercel set.
  routeRules: { '/**': { isr: 300 } },
})
