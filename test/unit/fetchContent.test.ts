import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { H3Event } from 'h3'
import { fetchDatabase, fetchQuery } from '../../src/runtime/internal/api'
import type { RequestEvent } from '../../src/runtime/internal/event'

const requestHeaders = {
  'content-length': '700000',
  'transfer-encoding': 'chunked',
  'content-encoding': 'gzip',
  'expect': '100-continue',
  'cookie': 'a=b',
  'authorization': 'Bearer token',
}

const $fetch = vi.fn().mockResolvedValue([])
const event = { $fetch, headers: new Headers(requestHeaders) } as unknown as H3Event

describe('fetchContent', () => {
  beforeEach(() => {
    $fetch.mockClear()
  })

  const expectForwardedHeaders = (headers: Record<string, string | undefined>) => {
    // Keys must be absent, not `undefined`: `new Headers()` stringifies
    // `undefined` values into a literal `content-encoding: undefined` header.
    expect(headers).not.toHaveProperty('content-length')
    expect(headers).not.toHaveProperty('transfer-encoding')
    expect(headers).not.toHaveProperty('content-encoding')
    expect(headers).not.toHaveProperty('expect')
    expect(headers).not.toHaveProperty('accept-encoding')
    expect(headers.cookie).toBe('a=b')
    expect(headers.authorization).toBe('Bearer token')
  }

  it('does not forward body headers of the incoming request to the query endpoint', async () => {
    await fetchQuery(event, 'test', 'SELECT 1')

    expect($fetch).toHaveBeenCalledTimes(1)
    const [url, options] = $fetch.mock.calls[0]!
    expect(url).toBe('/__nuxt_content/test/query')
    expect(options.method).toBe('POST')
    expect(options.body).toEqual({ sql: 'SELECT 1' })
    expectForwardedHeaders(options.headers)
    expect(options.headers['content-type']).toBe('application/json')
  })

  it('reads the headers of a web standard request event', async () => {
    const fetch = vi.fn().mockResolvedValue([])
    await fetchQuery({ req: { headers: new Headers(requestHeaders) } } as unknown as RequestEvent, 'test', 'SELECT 1', fetch)

    expect(fetch).toHaveBeenCalledTimes(1)
    const [, url, options] = fetch.mock.calls[0]!
    expect(url).toBe('/__nuxt_content/test/query')
    expectForwardedHeaders(options.headers)
  })

  it('does not set undefined headers when there is no incoming request', async () => {
    const fetch = vi.fn().mockResolvedValue('')
    await fetchDatabase(undefined, 'test', fetch)

    expect(fetch).toHaveBeenCalledTimes(1)
    const [, url, options] = fetch.mock.calls[0]!
    expect(url).toBe('/__nuxt_content/test/sql_dump.txt')
    expect(Object.values(options.headers)).not.toContain(undefined)
    expect(new Headers(options.headers).get('content-encoding')).toBeNull()
  })

  it('does not forward body headers of the incoming request to the dump endpoint', async () => {
    await fetchDatabase(event, 'test')

    expect($fetch).toHaveBeenCalledTimes(1)
    const [url, options] = $fetch.mock.calls[0]!
    expect(url).toBe('/__nuxt_content/test/sql_dump.txt')
    expectForwardedHeaders(options.headers)
    expect(options.headers['content-type']).toBe('text/plain')
  })
})
