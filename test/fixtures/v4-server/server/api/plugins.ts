import { defineEventHandler } from 'nuxt/server'
import { content } from '../content'

// Whether the v3 query API is installed on the server instance.
export default defineEventHandler(() => ({ query: 'query' in content }))
