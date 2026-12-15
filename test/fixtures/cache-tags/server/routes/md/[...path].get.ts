import { defineEventHandler, getRouterParam, serverFetch } from 'nuxt/server'

export default defineEventHandler(async event => (await serverFetch(event, `/raw/${getRouterParam(event, 'path') ?? ''}`)).text())
