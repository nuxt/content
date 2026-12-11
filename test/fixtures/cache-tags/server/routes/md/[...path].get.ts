import { defineEventHandler, getRouterParam, serverFetch } from 'nuxt/server'

// Served by a local fetch, as agent discovery serves `/<page>.md` from `/raw/<page>.md`.
export default defineEventHandler(async event => (await serverFetch(event, `/raw/${getRouterParam(event, 'path') ?? ''}`)).text())
