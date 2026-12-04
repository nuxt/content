import { defineEventHandler } from 'nuxt/server'

// A prerendered route of the project whose path only starts like the content API's.
export default defineEventHandler(() => 'guide')
