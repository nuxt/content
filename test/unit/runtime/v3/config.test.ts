import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, it, expect, vi } from 'vitest'
import { createContent, type JsonSchema, type Source } from 'comark-content'
import yaml from 'comark-content/plugins/yaml'
import { readContentConfigSources } from '../../../../src/runtime/v3'
import { createContentConfigSources, filterSource } from '../../../../src/runtime/v3/config/sources'
import fileMeta from '../../../../src/runtime/v3/server/file-meta'

const configPath = fileURLToPath(new URL('../../../fixtures/content-config/content.config.ts', import.meta.url))

function loadSources() {
  // `cwd`/`rootDir` are derived from the (absolute) config path.
  return readContentConfigSources(configPath) as Record<FixtureCollection, Source<JsonSchema>> & Record<string, Source | undefined>
}

type FixtureCollection = 'agencies' | 'blog' | 'custom' | 'docs' | 'guide' | 'index' | 'landing' | 'localized' | 'raw' | 'remote'

describe('readContentConfigSources', () => {
  it('creates one source per collection, skipping collections without a source', async () => {
    const sources = loadSources()
    expect(Object.keys(sources).sort()).toEqual([
      'agencies',
      'blog',
      'custom',
      'docs',
      'guide',
      'index',
      'landing',
      'localized',
      'raw',
      'remote',
      'single',
    ])
    expect(sources.empty).toBeUndefined()
  })

  it('merges the descriptors of a collection with multiple sources under its name', async () => {
    const sources = loadSources()
    expect(sources.landing).toBeDefined()
    // `merge` unions the child sources' keys behind the single collection name.
    expect((await sources.landing.keys()).sort()).toEqual(['blog.yml', 'index.md'])
  })

  it('carries the source prefix through', async () => {
    const sources = loadSources()
    expect(sources.docs.prefix).toBe('/docs')
    expect(sources.remote.prefix).toBe('/remote')
    // A string glob keeps its directory in the path, like v3 (`blog/a.md` → `/blog/a`).
    expect(sources.blog.prefix).toBe('/blog')
  })

  it('drops the numbering of a glob directory from paths and navigation, like v3', async () => {
    const content = createContent('guide', { source: loadSources().guide })
    expect((await content.list()).map(file => file.path)).toEqual(['/guide/intro'])
    const navigation = await content.navigation()
    expect(navigation).toMatchObject([
      { title: 'Guide', path: '/guide', children: [{ title: 'Introduction', path: '/guide/intro', stem: '1.intro' }] },
    ])
    // The folder comes from the prefix, not from a directory of the source.
    expect(navigation[0]).not.toHaveProperty('stem')
  })

  it('keeps the directory of a single-file source as its prefix, like v3', async () => {
    const sources = readContentConfigSources(configPath)
    // `docs/a.md` resolves to `/docs/a` in v3, not `/a`.
    expect(sources.single!.prefix).toBe('/docs')
    // A root-level file has no directory to keep.
    expect(sources.index!.prefix).toBeUndefined()
  })

  it('keeps a shared prefix on a merged source', async () => {
    const sources = loadSources()
    expect(sources.landing.prefix).toBe('/landing')
  })

  it('keeps paths, stems and reads distinct across merged prefixes', async () => {
    const cwd = fileURLToPath(new URL('../../../fixtures/content-config/content/', import.meta.url))
    const { pages } = createContentConfigSources({
      pages: {
        type: 'page',
        sources: [
          { cwd, include: 'docs/*.md', prefix: '/manual' },
          { cwd, include: 'blog/*.md', prefix: '/posts/' },
          { cwd, include: '1.guide/*.md', prefix: '' },
        ],
      },
    })
    const content = createContent('pages', { source: pages!, plugins: [fileMeta()] })
    const files = await content.list()
    expect(Object.fromEntries(files.map(file => [file.path, file.meta.stem]))).toEqual({
      '/manual/a': 'manual/a',
      '/posts/a': 'posts/a',
      '/posts/b': 'posts/b',
      '/intro': '1.intro',
    })
    expect(await pages!.getItem('manual/a.md')).toContain('doc a')
    expect(String(await pages!.getItemRaw('posts/a.md'))).toContain('post a')
  })

  it('removes a mounted key only when its last source disappears', async ({ onTestFinished }) => {
    const cwd = mkdtempSync(join(tmpdir(), 'content-watch-'))
    onTestFinished(() => rmSync(cwd, { recursive: true }))
    mkdirSync(join(cwd, 'docs'))
    writeFileSync(join(cwd, 'docs/a.md'), 'first')
    writeFileSync(join(cwd, 'a.md'), 'fallback')
    const { pages } = createContentConfigSources({
      pages: {
        type: 'page',
        sources: [
          { cwd, include: '**/*.md', prefix: '', exclude: ['a.md'] },
          { cwd, include: '*.md', prefix: '/docs' },
        ],
      },
    })
    const change = vi.fn()
    onTestFinished(await pages!.watch!(change))
    expect(await pages!.getItem('docs/a.md')).toBe('first')
    rmSync(join(cwd, 'docs/a.md'))
    await vi.waitFor(() => expect(change).toHaveBeenCalledWith('update', 'docs/a.md'))
    expect(await pages!.getItem('docs/a.md')).toBe('fallback')
    rmSync(join(cwd, 'a.md'))
    await vi.waitFor(() => expect(change).toHaveBeenLastCalledWith('remove', 'docs/a.md'))
  })

  // Every collection is its own instance, so the file meta is what tells a `data` collection apart.
  it('tags files with their collection type', async () => {
    const sources = loadSources()
    const list = async (name: FixtureCollection) => {
      const content = createContent(name, { source: sources[name], plugins: [yaml(), fileMeta()] })
      return (await content.list()).map(file => file.meta.collectionType)
    }
    expect(await list('blog')).toEqual(['page', 'page'])
    expect(await list('landing')).toEqual(['page', 'page'])
    expect(await list('index')).toEqual(['data'])
  })

  it('converts a data collection zod schema without injecting page defaults', async () => {
    const sources = loadSources()
    // `index` is a `data` collection: only its own fields, no title/seo/navigation.
    expect(sources.index.schema).toEqual({
      type: 'object',
      properties: { title: { type: 'string' } },
      required: ['title'],
    })
    // Approximate conversion → schema drives types/columns; runtime validation is opt-in.
    expect(sources.index.schema).toBeDefined()
  })

  it('injects v3 default page fields and merges the user schema over them', async () => {
    const sources = loadSources()
    const schema = sources.blog.schema!
    // Default page fields...
    expect(schema.properties).toMatchObject({
      title: { type: 'string' },
      description: { type: 'string' },
      seo: { type: ['object', 'null'] },
      navigation: { type: ['boolean', 'object'] },
      // ...plus the user's own fields.
      date: { type: 'string' },
      links: { type: 'array', items: { type: 'object' } },
      image: { type: 'string' },
    })
    // `title`/`description` come from the defaults; `date`/`links` are required
    // by the user schema; the optional `image` stays out.
    expect(schema.required?.sort()).toEqual(['date', 'description', 'links', 'title'])
  })

  it('injects page defaults even when a page collection has no schema', async () => {
    const sources = loadSources()
    expect(sources.docs.schema).toMatchObject({
      type: 'object',
      properties: { title: { type: 'string' }, description: { type: 'string' }, seo: { type: ['object', 'null'] } },
      required: ['title', 'description'],
    })
  })

  it('applies the collection schema (with page defaults) to a merged source', async () => {
    const sources = loadSources()
    expect(sources.landing.schema).toMatchObject({
      type: 'object',
      properties: { title: { type: 'string' }, description: { type: 'string' } },
      required: ['title', 'description'],
    })
  })

  it('leaves the schema undefined for a data collection that declares none', async () => {
    const sources = loadSources()
    expect(sources.raw.schema).toBeUndefined()
  })

  it('resolves a string glob source against the default content directory', async () => {
    const sources = loadSources()
    expect(await sources.blog.keys()).toEqual(expect.arrayContaining(['a.md', 'b.md']))
  })

  it('resolves a single-file string source', async () => {
    const sources = loadSources()
    expect(await sources.index.keys()).toEqual(['index.yml'])
  })

  it('applies the rebased exclude patterns', async () => {
    const sources = loadSources()
    const keys = await sources.docs.keys()
    expect(keys).toContain('a.md')
    expect(keys).not.toContain('data.json')
  })

  it('resolves an explicit relative cwd against the root directory', async () => {
    const sources = loadSources()
    // `cwd: './content/docs'` reads that directory directly (no exclude here).
    expect((await sources.custom.keys()).sort()).toEqual(['a.md', 'data.json'])
  })

  it('reads a nested glob directory', async () => {
    const sources = loadSources()
    expect(await sources.agencies.keys()).toEqual(['x.md'])
  })

  it('enforces the include glob beyond its static directory', async () => {
    const sources = loadSources()
    // `blog/*` is shallow: `blog/drafts/secret.md` stays out.
    expect((await sources.blog.keys()).sort()).toEqual(['a.md', 'b.md'])
    // `enterprise/agencies/*.md` excludes nested files and other extensions.
    expect(await sources.agencies.keys()).toEqual(['x.md'])
    // A direct read cannot bypass the listing.
    expect(await sources.blog.getItem('drafts/secret.md')).toBeNull()
    expect(await sources.agencies.getItemRaw('notes.yml')).toBeNull()
    expect(await sources.blog.getItem('a.md')).toContain('post a')
  })

  it('applies excludes with ancestor wildcards after rooting the source at the include directory', async () => {
    const sources = loadSources()
    // `i18n/*/private/**` must still match `private/notes.md` under `i18n/en`.
    expect(await sources.localized.keys()).toEqual(['page.md'])
    expect(await sources.localized.getItem('private/notes.md')).toBeNull()
    const content = createContent('localized', { source: sources.localized })
    expect((await content.list()).map(file => file.path)).toEqual(['/i18n/en/page'])
  })

  it('keeps files outside the include glob out of the collection', async () => {
    const content = createContent('blog', { source: loadSources().blog, plugins: [yaml()] })
    expect((await content.list()).map(file => file.path).sort()).toEqual(['/blog/a', '/blog/b'])
  })

  it('builds a GitHub source for a `repository` descriptor', async () => {
    const sources = loadSources()
    // GitHub sources expose a raw byte reader in addition to the base surface.
    expect(typeof sources.remote.keys).toBe('function')
    expect(typeof sources.remote.getItemRaw).toBe('function')
  })

  it('derives the root directory from the config file location', async () => {
    const sources = readContentConfigSources(configPath)
    expect(await sources.index!.keys()).toEqual(['index.yml'])
  })

  it('resolves a relative config path against a `file://` cwd', async () => {
    const sources = readContentConfigSources('../../../fixtures/content-config/content.config.ts', { cwd: import.meta.url })
    expect(await sources.index!.keys()).toEqual(['index.yml'])
  })

  it('resolves a relative config path against a directory cwd', async () => {
    const cwd = fileURLToPath(new URL('../../../fixtures/content-config', import.meta.url))
    const sources = readContentConfigSources('content.config.ts', { cwd })
    expect(await sources.index!.keys()).toEqual(['index.yml'])
  })
})

describe('filterSource', () => {
  // A source rooted at `docs/en`, keyed relative to it.
  const files: Record<string, string> = {
    'a.md': 'a',
    'nested/b.md': 'b',
    'private/notes.md': 'private',
    'data.yml': 'data',
    '.hidden.md': 'hidden',
  }

  // Shaped like the `forge` source: `entries`, `withRef`, and `watch`.
  function fakeSource(ref?: string): Source {
    return {
      prefix: '/docs',
      keys: () => Object.keys(files),
      entries: () => Object.keys(files).map(key => ({ key, hash: ref ?? 'sha' })),
      getItem: key => files[key] ?? (null as unknown as string),
      getItemRaw: key => files[key] ?? null,
      watch: (callback) => {
        for (const key of Object.keys(files)) callback('update', key)
        return () => {}
      },
      withRef: next => fakeSource(next),
    }
  }

  it('matches the include glob against the original path', async () => {
    const source = filterSource(fakeSource(), { base: 'docs/en', include: 'docs/en/*.md' })
    expect(source.prefix).toBe('/docs')
    // `dot: true`, like v3.
    expect(await source.keys()).toEqual(['a.md', '.hidden.md'])
  })

  it('matches exclude globs with ancestor wildcards against the original path', async () => {
    const source = filterSource(fakeSource(), { base: 'docs/en', include: 'docs/en/**', exclude: ['docs/*/private/**'] })
    expect(await source.keys()).toEqual(['a.md', 'nested/b.md', 'data.yml', '.hidden.md'])
  })

  it('applies excludes to a source without an include glob', async () => {
    const source = filterSource(fakeSource(), { base: 'docs/en', exclude: ['**/private/**'] })
    expect(await source.keys()).not.toContain('private/notes.md')
  })

  it('narrows entries, reads, and watch events', async () => {
    const source = filterSource(fakeSource(), { base: 'docs/en', include: 'docs/en/**/*.md', exclude: ['docs/*/private/**'] })
    expect((await source.entries!()).map(entry => entry.key)).toEqual(['a.md', 'nested/b.md', '.hidden.md'])
    expect(await source.getItem('a.md')).toBe('a')
    expect(await source.getItem('private/notes.md')).toBeNull()
    expect(await source.getItemRaw('private/notes.md')).toBeNull()
    expect(await source.getItemRaw('data.yml')).toBeNull()

    const seen: string[] = []
    await source.watch!((_event, key) => seen.push(key))
    expect(seen).toEqual(['a.md', 'nested/b.md', '.hidden.md'])
  })

  it('keeps the filter on a source pinned with `withRef`', async () => {
    const pinned = filterSource(fakeSource(), { base: 'docs/en', include: 'docs/en/*.md', exclude: ['docs/*/.hidden.md'] }).withRef!('v1')
    expect(await pinned.keys()).toEqual(['a.md'])
    expect(await pinned.entries!()).toEqual([{ key: 'a.md', hash: 'v1' }])
    expect(await pinned.getItem('private/notes.md')).toBeNull()
  })

  it('ignores a leading `./` in the base, like v3', async () => {
    const source = filterSource(fakeSource(), { base: './docs/en', include: './docs/en/*.md', exclude: ['docs/en/.hidden.md'] })
    expect(await source.keys()).toEqual(['a.md'])
  })

  it('maps a single-file source to its own path', async () => {
    const single: Source = { keys: () => ['a.md'], getItem: () => 'a', getItemRaw: () => 'a' }
    expect(await filterSource(single, { base: 'docs/a.md', single: true, exclude: ['docs/*.md'] }).keys()).toEqual([])
    expect(await filterSource(single, { base: 'docs/a.md', single: true, exclude: ['blog/*.md'] }).keys()).toEqual(['a.md'])
  })

  it('returns the source unchanged without include or exclude', () => {
    const source = fakeSource()
    expect(filterSource(source, { base: 'docs/en' })).toBe(source)
  })
})
