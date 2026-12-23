import { kebabCase } from 'comark/utils'
import { getCurrentInstance, h, type FunctionalComponent } from 'vue'
import { componentNames, LazyNuxtLink } from '#components'
import { components as base } from '#build/content/components.mjs'

// The filtered map omits global components, which are only available at render time.
const link: FunctionalComponent = (props, { slots }) => {
  const globals = getCurrentInstance()!.appContext.components
  return h(globals.ProseNuxtLink ?? globals.NuxtLink ?? LazyNuxtLink, props, slots)
}

export const components: typeof base = { 'nuxt-link': link, ...base }

// V3 accepts `u-page-c-t-a` for `UPageCTA`, which the filtered map keys by `u-page-cta`.
for (const pascalName of componentNames) {
  const name = pascalName.replace(/^Prose(?=[A-Z])/, '')
  const component = base[kebabCase(name)]
  if (component) components[name.replace(/\B[A-Z]/g, '-$&').toLowerCase()] ??= component
}
