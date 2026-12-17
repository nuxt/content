import micromatch from 'micromatch'

export interface PrerenderRouteRule {
  prerender?: boolean
}

function patternSpecificity(pattern: string): number {
  if (!pattern.includes('*')) {
    return Number.POSITIVE_INFINITY
  }
  const segments = pattern.split('/').filter(Boolean)
  const staticCount = segments.filter(seg => !seg.includes('*')).length
  const wildcardIndex = segments.findIndex(seg => seg.includes('*'))
  const prefixDepth = wildcardIndex === -1 ? segments.length : wildcardIndex
  return prefixDepth * 1000 + staticCount * 100 + segments.length
}

/**
 * Returns `false` when matching `routeRules` (exact or wildcard, across
 * `nuxt.options.routeRules` and `nuxt.options.nitro.routeRules`) explicitly
 * disable prerendering for `route`.
 */
export function shouldPrerenderCollectionDump(
  route: string,
  nuxtRouteRules?: Record<string, PrerenderRouteRule | undefined>,
  nitroRouteRules?: Record<string, PrerenderRouteRule | undefined>,
): boolean {
  const mergedRules: Record<string, PrerenderRouteRule> = {}
  for (const source of [nuxtRouteRules, nitroRouteRules]) {
    if (!source) continue
    for (const [pattern, rule] of Object.entries(source)) {
      if (!rule) continue
      const prev = mergedRules[pattern]
      mergedRules[pattern] = {
        ...prev,
        ...rule,
        prerender: rule.prerender ?? prev?.prerender,
      }
    }
  }

  let bestSpecificity = -1
  let resolvedPrerender: boolean | undefined

  for (const [pattern, rule] of Object.entries(mergedRules)) {
    if (typeof rule.prerender !== 'boolean') continue
    const normalizedPattern = pattern !== '/' && pattern.endsWith('/') ? pattern.slice(0, -1) : pattern
    const matches = normalizedPattern === route || micromatch.isMatch(route, normalizedPattern, { dot: true })
    if (!matches) continue

    const specificity = patternSpecificity(normalizedPattern)
    if (specificity >= bestSpecificity) {
      bestSpecificity = specificity
      resolvedPrerender = rule.prerender
    }
  }

  return resolvedPrerender !== false
}
