// @vitest-environment node

import { createResolver } from '@nuxt/kit'
import { setup, $fetch } from '@nuxt/test-utils/e2e'
import { describe, expect, test } from 'vitest'

const resolver = createResolver(import.meta.url)

describe('markdown links to public assets', async () => {
  await setup({ rootDir: resolver.resolve('./fixtures/public-asset-links'), dev: false })

  test('renders native links for deployed files and preserves ordinary navigation', async () => {
    const html = await $fetch<string>('/docs/')
    const rendered = html.replace(/<!--[\s\S]*?-->/g, '')
    const link = (text: string) => rendered.match(new RegExp(`<a [^>]*>${text}</a>`))?.[0]

    expect(link('Public file')).toContain('href="/docs/files/guide.txt?download=1#intro"')
    expect(link('Nitro file')).toContain('href="/docs/downloads/notes.txt"')
    expect(link('Late Nitro file')).toContain('href="/docs/late-downloads/notes.txt"')
    expect(link('Missing file')).toContain('href="/docs/files/missing.txt"')
    // The three existing assets get the external link prop in the content payload.
    // On same-origin links Nuxt does not emit a rel attribute for it.
    expect((html.match(/"external":/g) || [])).toHaveLength(3)
    expect(link('Same-page fragment')).toContain('#downloads')
    expect(link('Outside file')).toContain('href="https://example.com/files/guide.txt"')

    expect(await $fetch('/docs/files/guide.txt')).toBe('public file fixture\n')
    expect(await $fetch('/docs/downloads/notes.txt')).toBe('nitro file fixture\n')
    expect(await $fetch('/docs/late-downloads/notes.txt')).toBe('nitro file fixture\n')
  }, 30_000)
})
