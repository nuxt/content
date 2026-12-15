import { AsyncLocalStorage } from 'node:async_hooks'
// Only Nitro 2 is installed here; `import type` is erased, and Nitro 3 is typed below.
import type { NitroApp } from 'nitropack/types'
import { useServerHooks, type NuxtRequestEvent } from 'nuxt/server'
import { content } from '#content/server'
import { instancesOf, type ContentSurface } from '../../shared/instances'

type H3Event = Parameters<NitroApp['h3App']['handler']>[0]

interface Reads {
  tags: Set<string>
  event?: NuxtRequestEvent
}

const requests = new AsyncLocalStorage<Reads>()

// Vercel's limits, the strictest across supported CDNs.
const MAX_TAGS = 128
const MAX_TAG_BYTES = 256
// Printable ASCII, as hosts require, without the comma that separates tags in a header.
const TAG = /^[\x21-\x2B\x2D-\x7E]+$/
const header = import.meta.content.cacheTagHeader

export default (nitroApp: NitroApp) => {
  if (import.meta.prerender) return
  for (const instance of instancesOf(content as ContentSurface)) {
    // `withRef()` instances, such as previews, don't get this hook.
    instance.hooks.hook('read:after', ({ tags }) => {
      const reads = requests.getStore()
      for (const tag of tags) reads?.tags.add(tag)
    })
  }
  if ('h3App' in nitroApp) tagNitro2(nitroApp)
  else tagNitro3(nitroApp as unknown as Nitro3App)
}

async function cacheTags(reads: Reads) {
  if (!reads.tags.size) return []
  let tags = [...reads.tags]
  await useServerHooks().callHook('content:cache-tags', tags, { event: reads.event! })
  // Fitted after the hook, which can add tags. `refresh()` returns `content:query` when a document changes and `content` without a baseline.
  // Path tags can keep a comma, and the hook can add any character.
  if (tags.length > MAX_TAGS || tags.some(tag => tag.length > MAX_TAG_BYTES || !TAG.test(tag))) tags = ['content', 'content:query']
  // Read Vercel's request context directly to avoid a `@vercel/functions` dependency.
  const vercel = (globalThis as { [key: symbol]: { get?: () => { addCacheTag?: (tags: string[]) => Promise<void> } } | undefined })[Symbol.for('@vercel/request-context')]
  if (tags.length) await vercel?.get?.()?.addCacheTag?.(tags)
  return tags
}

function tagNitro2(nitroApp: NitroApp) {
  const { h3App } = nitroApp
  const pending = new WeakMap<H3Event, Reads>()
  const send = async (event: H3Event) => {
    const reads = pending.get(event)
    if (!reads) return
    pending.delete(event)
    const tags = await cacheTags(reads)
    if (header && tags.length && !event.node.res.headersSent) event.node.res.setHeader(header, tags.join(','))
  }

  const handler = h3App.handler
  h3App.handler = async (event) => {
    if (requests.getStore()) return handler(event)
    const reads: Reads = { tags: new Set(), event: event as unknown as NuxtRequestEvent }
    pending.set(event, reads)
    await requests.run(reads, () => handler(event))
    // A handler that sends its response itself skips `beforeResponse`.
    await send(event)
  }
  nitroApp.hooks.hook('beforeResponse', send)

  // h3 renders an error after the handler, outside its store: tag the response before Nuxt renders its error page.
  // The error page renders in the same store, so its reads don't tag a response of their own.
  const onError = h3App.options.onError
  h3App.options.onError = async (error, event) => {
    const reads = pending.get(event)
    await send(event)
    return reads ? requests.run(reads, () => onError?.(error, event)) : onError?.(error, event)
  }
}

interface Nitro3App {
  fetch: (request: Request) => Promise<Response>
  hooks: { hook: (name: 'request', handler: (event: NuxtRequestEvent) => void) => void }
}

function tagNitro3(nitroApp: Nitro3App) {
  // Nitro 3 renders errors inside `fetch()`, so an error page's reads tag its response too.
  const fetch = nitroApp.fetch
  nitroApp.fetch = (request) => {
    if (requests.getStore()) return fetch(request)
    const reads: Reads = { tags: new Set() }
    return requests.run(reads, async () => {
      let response = await fetch(request)
      const tags = await cacheTags(reads)
      if (header && tags.length) {
        // `Response.redirect()` and fetched responses have immutable headers.
        response = new Response(response.body, response)
        response.headers.set(header, tags.join(','))
      }
      return response
    })
  }
  // Sub-requests fire `request` in the same store; keep the top-level event.
  nitroApp.hooks.hook('request', (event) => {
    const reads = requests.getStore()
    if (reads) reads.event ??= event
  })
}
