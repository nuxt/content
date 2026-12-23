import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, it, expect } from 'vitest'
import { setup, $fetch, useTestContext } from '@nuxt/test-utils/e2e'

describe('content components', async () => {
  await setup({
    rootDir: fileURLToPath(new URL('../fixtures/components', import.meta.url)),
  })

  it('exports content components without path prefixes from the app and its layers', async () => {
    const html = await $fetch<string>('/examples')
    expect(html.match(/<span>Modal example<\/span>/g)).toHaveLength(2)
    expect(html).toContain('class="bundled-component"')
  })

  it('only adds components used in Markdown to the lazy component map', () => {
    const template = readFileSync(join(useTestContext().nuxt!.options.buildDir, 'content/components.mjs'), 'utf8')
    expect(template).toContain('"test-bundled": defineAsyncComponent(() => import(')
    expect(template).toContain('"test-chunked": defineAsyncComponent(() => import(')
    expect(template).not.toContain('ModalExample.vue')
    expect(template).not.toContain('helpers.ts')
  })

  it('prefers a global ProseNuxtLink over the v3 fallback', async () => {
    expect(await $fetch<string>('/')).toMatch(/<span [^>]*class="custom-link"[^>]*>.*?Custom link.*?<\/span>/s)
  })

  const findLink = (html: string, label: string) => {
    const match = html.match(new RegExp(`<a\\b[^>]*>${label}</a>`))
    expect(match, `link "${label}" is rendered`).toBeTruthy()
    return match![0]
  }

  describe('links render through `NuxtLink` (registered as `A`)', () => {
    it('marks a link to the current route as active', async () => {
      const link = findLink(await $fetch<string>('/'), 'Home link')
      expect(link).toContain('href="/"')
      // Added by NuxtLink (vue-router `RouterLink`); a plain `<a>` has neither.
      expect(link).toContain('aria-current="page"')
      expect(link).toContain('router-link-exact-active')
    })

    it('renders internal links as router links', async () => {
      const link = findLink(await $fetch<string>('/'), 'Internal link')
      expect(link).toContain('href="/about"')
      expect(link).not.toContain('aria-current')
      expect(link).not.toContain('rel=')
    })

    it('adds `rel="nofollow"` to external links, as in v3', async () => {
      const link = findLink(await $fetch<string>('/'), 'External link')
      expect(link).toContain('href="https://nuxt.com"')
      expect(link).toContain('rel="nofollow"')
    })

    it('keeps the `rel` an external link sets', async () => {
      const html = await $fetch<string>('/')
      expect(findLink(html, 'Sponsored link')).toContain('rel="sponsored"')
      expect(findLink(html, 'Nofollow link')).toContain('rel="nofollow"')
    })
  })

  // Editors and agent adapters stringify the stored document: it must not include the added `rel`.
  it('stringifies links back to the markdown the author wrote', async () => {
    const markdown = await $fetch<string>('/api/markdown', { responseType: 'text' })
    expect(markdown).toContain('[External link](https://nuxt.com)\n')
    expect(markdown).toContain('[Sponsored link](https://sponsor.dev){rel="sponsored"}')
    expect(markdown).toContain('[Nofollow link](https://nofollow.dev){rel="nofollow"}')
  })

  it('prefers app content over regular and layer components with the same name', async () => {
    expect(await $fetch<string>('/')).toContain('<div class="bundled-component">')
  })

  it('renders an acronym by both its registered name and nested path', async () => {
    const html = await $fetch<string>('/')
    expect(html.match(/<span>My UI<\/span>/g)).toHaveLength(2)
  })

  it('renders a lazy component from `components/content/*.lazy.vue`', async () => {
    expect(await $fetch<string>('/')).toContain('<div class="chunked-component">')
  })

  it('renders a global component', async () => {
    expect(await $fetch<string>('/')).toContain('<div class="instanced-component">')
  })

  // `components/TestUnused.vue` imports a missing file: the build only succeeds when
  // components no document uses are left out.
  it('renders a project component used by a document', async () => {
    expect(await $fetch<string>('/')).toContain('<div class="project-component">')
  })
})
