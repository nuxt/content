import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createContent } from 'comark-content'
import markdownFields, { markdownField } from 'comark-content/plugins/markdown-fields'
import fs from 'comark-content/sources/fs'
import { describe, expect, it, onTestFinished, vi } from 'vitest'
import type { Nuxt } from 'nuxt/schema'

const templates = vi.hoisted(() => new Map<string, () => string | Promise<string>>())

vi.mock('@nuxt/kit', async (importOriginal) => {
  const original = await importOriginal<typeof import('@nuxt/kit')>()
  return {
    ...original,
    addTypeTemplate: ({ filename, getContents }: { filename: string, getContents: () => string }) => {
      templates.set(filename, getContents)
      return { dst: filename }
    },
  }
})

const { setupTypes } = await import('../../../src/build/typegen')

describe('setupTypes', () => {
  it('generates types for an instance with markdown fields', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'content-typegen-'))
    onTestFinished(() => rmSync(dir, { recursive: true, force: true }))
    writeFileSync(join(dir, 'index.md'), '---\ntagline: Hello **world**\n---\n\n# Home\n')

    const content = createContent('site', {
      source: fs(dir, { schema: { type: 'object', properties: { tagline: markdownField() } } }),
      plugins: [markdownFields()],
    })
    setupTypes({ options: { typescript: {}, nitro: {} } } as Nuxt, content, {})

    const types = await templates.get('content/types.d.ts')!()
    expect(types).not.toContain('generateSourceTypes failed')
    expect(types).toContain(`'site': { data: SiteData; row: SiteRow; fields: { 'tagline': MarkdownDocument } }`)
    expect(types).toContain('tagline?: MarkdownDocument')
  })
})
