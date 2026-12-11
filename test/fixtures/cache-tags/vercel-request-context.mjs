// Loaded with `node --import` before the Vercel function: stands in for Vercel's request context.
// Echoes the tags `addCacheTag()` attaches to a response in its `x-cache-tags` header.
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
