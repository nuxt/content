import { useServerHooks } from 'nuxt/server'

export default () => {
  useServerHooks().hook('content:cache-tags', (tags, { event }) => {
    const { pathname } = getRequestURL(event)
    // As a site does for an index that follows every page: any change purges it.
    if (pathname === '/raw/guide') tags.push('content:query')
    // Past the limit once edited.
    if (pathname === '/raw/other') tags.push(...Array.from({ length: 128 }, (_, index) => `custom:${index}`))
    // A header can't carry it.
    if (pathname === '/raw/unicode') tags.push('custom:café')
  })
}
