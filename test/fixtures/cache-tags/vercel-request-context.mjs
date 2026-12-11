// Preloaded with `node --import` to stub `@vercel/request-context` and expose tags in `x-cache-tags`.
import { AsyncLocalStorage } from 'node:async_hooks'
import { Server } from 'node:http'

const context = new AsyncLocalStorage()
globalThis[Symbol.for('@vercel/request-context')] = { get: () => context.getStore() }

const emit = Server.prototype.emit
Server.prototype.emit = function (name, req, res) {
  if (name !== 'request') return emit.apply(this, arguments)
  const addCacheTag = async (tags) => {
    res.setHeader('x-cache-tags', [res.getHeader('x-cache-tags'), ...[tags].flat()].filter(Boolean).join(','))
  }
  return context.run({ addCacheTag }, () => emit.apply(this, arguments))
}
