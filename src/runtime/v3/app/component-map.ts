import { kebabCase } from 'comark/utils'
import { componentNames, LazyNuxtLink } from '#components'
import { components as base } from '#build/content/components.mjs'

export const components: typeof base = { 'nuxt-link': LazyNuxtLink, ...base }

// V3 accepts `u-page-c-t-a` for `UPageCTA`, which the filtered map keys by `u-page-cta`.
for (const pascalName of componentNames) {
  const name = pascalName.replace(/^Prose(?=[A-Z])/, '')
  const component = base[kebabCase(name)]
  if (component) components[name.replace(/\B[A-Z]/g, '-$&').toLowerCase()] ??= component
}
