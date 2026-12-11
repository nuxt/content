import { AsyncLocalStorage } from 'node:async_hooks'
// Only Nitro 2 is installed here; the type import is erased, and Nitro 3's app is typed below.
import type { NitroApp } from 'nitropack/types'
import type { NuxtRequestEvent } from 'nuxt/schema'
import { useServerHooks } from 'nuxt/server'
import { content } from '#content/server'
import { instancesOf, type ContentSurface } from '../../shared/instances'

type H3Event = Parameters<NitroApp['h3App']['handler']>[0]

/** The `read:after` tags of a top-level request, including the local fetches it made, such as `/__nuxt_content` during SSR. */
interface Reads {
  tags: Set<string>
  event?: NuxtRequestEvent
}

const requests = new AsyncLocalStorage<Reads>()

/** Vercel's limits, the strictest of the hosts comark-content documents. */
const MAX_TAGS = 128
const MAX_TAG_BYTES = 256
const encoder = new TextEncoder()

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

/** The tags of `reads` that fit the host, after the `content:cache-tags` hook, which can edit them. Vercel gets them through `addCacheTag()`. */
async function cacheTags(reads: Reads): Promise<string[]> {
  if (!reads.tags.size) return []
  // A refresh that changes a document returns `content:query`, and one without a baseline `content`.
  const tags = reads.tags.size > MAX_TAGS || [...reads.tags].some(tag => encoder.encode(tag).length > MAX_TAG_BYTES)
    ? ['content', 'content:query']
    : [...reads.tags]
  await useServerHooks().callHook('content:cache-tags', tags, { event: reads.event! })
  // What `addCacheTag()` from `@vercel/functions` calls.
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
      const response = await fetch(request)
      const tags = await cacheTags(reads)
      if (header && tags.length) response.headers.set(header, tags.join(','))
      return response
    })
  }
  // A store's first request event is its top-level one.
  nitroApp.hooks.hook('request', (event) => {
    const reads = requests.getStore()
    if (reads) reads.event ??= event
  })
}
