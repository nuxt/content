import { describe, expect, it } from 'vitest'
import { resolvePublicAssetLink } from '../../src/utils/content/public-assets'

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
