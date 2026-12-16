import { useServerHooks } from 'nuxt/server'

export default () => {
  // As a site that serves a document under another route.
  useServerHooks().hook('content:warm-routes', (routes) => {
    const index = routes.indexOf('/other')
    if (index !== -1) routes[index] = '/renamed/other'
  })
}
