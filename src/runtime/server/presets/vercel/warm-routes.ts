import { matchRouteRules, useRuntimeConfig } from 'nuxt/server'
import { content } from '#content/server'
import { instancesOf, isHub, type ContentSurface } from '../../../shared/instances'

// Partials (`_partial.md`) and metadata (`.navigation.yml`) are documents no page renders.
const isPage = (path: string) => !path.split('/').some(segment => segment.startsWith('_') || segment.startsWith('.'))

/** Add the pages a refresh changed, and their payloads, to `urls.warm`: ISR serves them stale until a request renders them again. */
export default () => {
  if (import.meta.prerender) return
  const surface = content as ContentSurface
  for (const instance of instancesOf(surface)) {
    if (!instance.getSource()?.followRef) continue
    const refresh = instance.refresh.bind(instance)
    instance.refresh = async () => {
      const result = await refresh()
      // The instance already moved to the new commit: losing its tags and purge URLs would leave them unrecoverable.
      try {
        // Every page renders the navigation; a hub merges it across instances.
        const paths = result.navigation ? (await (isHub(surface) ? surface.list() : surface.list())).map(item => item.path) : result.changed
        const routes = [...new Set(paths.filter(isPage))].sort()
        const base = useRuntimeConfig().app.baseURL.replace(/\/+$/, '')
        // As Nuxt's renderer: a payload is extracted at runtime only for an ISR or cached route.
        const payloads = import.meta.content.payloadExtraction
          ? routes.filter((route) => {
              const rules = matchRouteRules(route)
              return rules.isr || rules.cache
            })
          : []
        result.urls.warm.push(...new Set([
          ...routes.map(route => base + encodeURI(route)),
          ...payloads.map(route => `${base}${route === '/' ? '' : encodeURI(route)}/_payload.json`),
        ]))
      }
      catch (error) {
        console.warn(`[@nuxt/content] Could not add the pages of \`${instance.name}\` to \`urls.warm\`:`, error)
      }
      return result
    }
  }
}
