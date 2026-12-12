// @vitest-environment node

import type { Nuxt } from '@nuxt/schema'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { getPublicAssetLinks, resolvePublicAssetLink } from '../../src/utils/content/public-assets'

const assets = {
  baseURL: '/docs/',
  files: new Set(['/files/report 2026.pdf', '/downloads/manual.pdf']),
  checksum: '',
}

describe('public asset link matching', () => {
  it('matches encoded file names and preserves the base, query, and fragment', () => {
    expect(resolvePublicAssetLink('/files/report%202026.pdf?download=1#page=2', assets))
      .toBe('/docs/files/report%202026.pdf?download=1#page=2')
    expect(resolvePublicAssetLink('/docs/downloads/manual.pdf', assets))
      .toBe('/docs/downloads/manual.pdf')
    expect(resolvePublicAssetLink('/downloads/manual.pdf?print=true', { ...assets, baseURL: '/' }))
      .toBe('/downloads/manual.pdf?print=true')
  })

  it.each([
    '/files/report-2026.pdf',
    '/downloads/',
    'downloads/manual.pdf',
    '#section',
    '/files/%ZZ.pdf',
    '//example.com/downloads/manual.pdf',
    'https://example.com/downloads/manual.pdf',
  ])('does not classify %s as a known public path', (href) => {
    expect(resolvePublicAssetLink(href, assets)).toBeUndefined()
  })
})

describe('configured public asset directories', () => {
  it('skips undefined Nitro entries and still inventories valid directories', async () => {
    const root = fileURLToPath(new URL('../fixtures/public-asset-links/', import.meta.url))
    const nuxt = {
      options: {
        rootDir: root,
        srcDir: root,
        serverDir: root,
        alias: {},
        app: { baseURL: '/docs/' },
        nitro: {
          publicAssets: [
            undefined,
            { dir: './nitro-assets', baseURL: '/downloads/' },
          ],
        },
      },
    } as Nuxt

    expect((await getPublicAssetLinks(nuxt)).files).toEqual(new Set(['/downloads/notes.txt']))
  })
})
