import { matchRouteRules, useRuntimeConfig } from 'nuxt/server'
import { content } from '#content/server'
import { instancesOf, type ContentSurface } from '../../../shared/instances'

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
        let paths = result.changed
        // Every page renders the navigation; a hub merges it across instances.
        if (result.navigation) {
          const documents = await Promise.all(instancesOf(surface).map(item => item.list()))
          paths = documents.flat().map(item => item.path)
        }
        const routes = [...new Set(paths.filter(isPage))].sort()
        const base = useRuntimeConfig().app.baseURL.replace(/\/+$/, '')
        // As Nuxt's renderer: a payload is extracted at runtime only for an ISR or cached route.
        const isCached = (route: string) => {
          const rules = matchRouteRules(route)
          return rules.isr || rules.cache
        }
        const payloads = import.meta.content.payloadExtraction ? routes.filter(isCached) : []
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
