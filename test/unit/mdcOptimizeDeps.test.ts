// @vitest-environment node
import fs, { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { loadNuxt } from '@nuxt/kit'
import type { Nuxt, ViteConfig } from '@nuxt/schema'
import mdcModule from '@nuxtjs/mdc'
import { dirname, join } from 'pathe'
import { describe, expect, it, onTestFinished, vi } from 'vitest'
import type { ModuleOptions } from '../../src/types'
import { configureMDCModule } from '../../src/utils/mdc'

vi.mock('node:fs', async (importOriginal) => {
  const original = await importOriginal<typeof import('node:fs')>()
  return { ...original, realpathSync: vi.fn(original.realpathSync) }
})

function emitMdcDone(nuxt: Nuxt, dir: string, disabled = false) {
  return nuxt.callHook('module:done', {
    name: '@nuxtjs/mdc',
    meta: { name: '@nuxtjs/mdc', disabled },
    path: join(dir, 'dist/module.mjs'),
    timings: { setup: 0 },
  })
}

async function setupNuxt(mdcOrder?: 'before' | 'after', mdcDir?: string) {
  const nuxt = await loadNuxt({ ready: false })
  onTestFinished(() => nuxt.close())

  const setupMDC = async () => {
    await nuxt.runWithContext(() => mdcModule({}, nuxt))
    if (mdcDir) {
      // Keep the real module's templates from pointing outside the fixture.
      nuxt.options.build.templates = []
    }
  }
  if (mdcOrder === 'before') {
    await setupMDC()
    if (mdcDir) {
      nuxt.options.modulesDir.push(join(mdcDir, 'node_modules'))
    }
  }
  await nuxt.runWithContext(() => configureMDCModule({ renderer: {} } as ModuleOptions, nuxt))
  if (mdcOrder === 'after') {
    await setupMDC()
    if (mdcDir) {
      await emitMdcDone(nuxt, mdcDir)
    }
  }

  await nuxt.callHook('modules:done')
  return nuxt
}

function createPackage(dir: string, name: string) {
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ name }))
}

function linkPackage(target: string, link: string) {
  mkdirSync(dirname(link), { recursive: true })
  symlinkSync(target, link, 'junction')
}

function linkedContent() {
  const dir = mkdtempSync(join(fs.realpathSync(tmpdir()), 'content-mdc-'))
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }))
  const root = join(dir, 'app')
  const content = join(dir, 'linked/node_modules/@nuxt/content')
  createPackage(content, '@nuxt/content')
  linkPackage(content, join(root, 'node_modules/@nuxt/content'))
  return {
    root,
    appMdc: join(root, 'node_modules/@nuxtjs/mdc'),
    contentMdc: join(content, 'node_modules/@nuxtjs/mdc'),
  }
}

function splitInstall() {
  const dirs = linkedContent()
  createPackage(dirs.appMdc, '@nuxtjs/mdc')
  createPackage(dirs.contentMdc, '@nuxtjs/mdc')
  return dirs
}

async function expectMdcFrom(nuxt: Nuxt, source: 'app' | 'content', root?: string, preserveSymlinks = false) {
  const config: ViteConfig = { root, resolve: { preserveSymlinks }, vue: { template: { compilerOptions: {} } } }
  await nuxt.callHook('vite:extend', { nuxt, config })
  const debug = source === 'app' ? '@nuxtjs/mdc > debug' : '@nuxt/content > @nuxtjs/mdc > debug'
  expect(config.optimizeDeps?.include?.filter(id => id.endsWith('@nuxtjs/mdc > debug'))).toEqual([debug])
  expect(config.optimizeDeps?.include?.filter(id => id === '@nuxt/content > slugify')).toHaveLength(1)
}

describe('MDC optimizeDeps', () => {
  it.each(['before', 'after'] as const)('resolves MDC dependencies when MDC runs %s Content', async (order) => {
    const nuxt = await setupNuxt(order)
    const config: ViteConfig = {
      vue: { template: { compilerOptions: {} } },
      optimizeDeps: { include: ['@nuxtjs/mdc > unified > extend'] },
    }

    await nuxt.callHook('vite:extend', { nuxt, config })

    expect(config.optimizeDeps?.include).toContain('@nuxt/content > @nuxtjs/mdc > debug')
    expect(config.optimizeDeps?.include).toContain('@nuxt/content > @nuxtjs/mdc > unified > extend')
    expect(config.optimizeDeps?.include).toContain('@nuxt/content > slugify')
    expect(config.optimizeDeps?.include).not.toContainEqual(expect.stringMatching(/^@nuxtjs\/mdc > /))

    const firstRun = config.optimizeDeps?.include?.slice()
    await nuxt.callHook('vite:extend', { nuxt, config })
    expect(config.optimizeDeps?.include).toEqual(firstRun)
  })

  it('initializes missing optimizeDeps and include', async () => {
    const nuxt = await setupNuxt()
    const configs: ViteConfig[] = [{}, { optimizeDeps: {} }]

    for (const config of configs) {
      await nuxt.callHook('vite:extend', { nuxt, config })
      expect(config.optimizeDeps?.include).toEqual(['@nuxt/content > slugify'])
    }
  })

  it.each([
    { order: 'before', installed: 'app', strict: false },
    { order: 'after', installed: 'app', strict: false },
    { order: 'after', installed: 'content', strict: false },
    { order: 'after', installed: 'content', strict: true },
  ] as const)('targets the $installed copy of MDC installed $order Content (strict: $strict)', async ({ order, installed, strict }) => {
    const { root, appMdc, contentMdc } = linkedContent()
    createPackage(contentMdc, '@nuxtjs/mdc')
    if (!strict) {
      createPackage(appMdc, '@nuxtjs/mdc')
    }
    const nuxt = await setupNuxt(order, installed === 'app' ? appMdc : contentMdc)
    const config: ViteConfig = {
      root,
      vue: { template: { compilerOptions: {} } },
      optimizeDeps: { include: ['@nuxtjs/mdc > unified > extend'] },
    }

    await nuxt.callHook('vite:extend', { nuxt, config })
    const include = config.optimizeDeps?.include?.slice()
    const prefix = installed === 'app' ? '@nuxtjs/mdc > ' : '@nuxt/content > @nuxtjs/mdc > '
    expect(include).toContain(`${prefix}debug`)
    expect(include).toContain(`${prefix}unified > extend`)
    expect(include?.filter(id => id === '@nuxt/content > slugify')).toHaveLength(1)

    await nuxt.callHook('vite:extend', { nuxt, config })
    expect(config.optimizeDeps?.include).toEqual(include)
  })

  it.each([
    ['mdc-highlighter.mjs', 'shikiPath', 'content'],
    ['mdc-highlighter.mjs', 'shikiPath', 'app'],
    ['mdc-highlighter.mjs', '_path', 'content'],
    ['mdc-highlighter.mjs', '_path', 'app'],
    ['mdc-imports.mjs', '_path', 'content'],
    ['mdc-configs.mjs', '_path', 'content'],
  ] as const)('uses %s %s to identify the inline MDC module from %s', async (filename, field, source) => {
    const { root, appMdc, contentMdc } = splitInstall()
    const nuxt = await setupNuxt('after')
    const selected = source === 'app' ? appMdc : contentMdc
    const other = source === 'app' ? contentMdc : appMdc
    nuxt.options.modulesDir = []
    nuxt.options.build.templates = [
      { filename: 'mdc-configs.mjs', _path: join(other, 'dist/module.mjs') },
      {
        filename,
        options: { shikiPath: field === 'shikiPath' ? join(selected, 'dist/runtime/highlighter/shiki.js') : undefined },
        _path: join(field === '_path' ? selected : other, 'dist/module.mjs'),
      },
      { filename: 'unrelated.mjs', _path: join(other, 'dist/module.mjs') },
    ]
    await expectMdcFrom(nuxt, source, root)
  })

  it('keeps the app chain for an inline MDC module with no installation path or templates', async () => {
    const { root } = splitInstall()
    const nuxt = await setupNuxt('after')
    nuxt.options.modulesDir = []
    nuxt.options.build.templates = []
    await expectMdcFrom(nuxt, 'app', root)
  })

  it.each([true, false])('resolves a relative Vite root with preserveSymlinks=%s', async (preserveSymlinks) => {
    const { root, appMdc } = splitInstall()
    const nuxt = await setupNuxt('after', appMdc)
    mkdirSync(join(root, 'app'))
    const cwd = vi.spyOn(process, 'cwd').mockReturnValue(join(root, 'app'))
    try {
      await expectMdcFrom(nuxt, 'app', '.', preserveSymlinks)
    }
    finally {
      cwd.mockRestore()
    }
  })

  it('searches the real parent of a linked Vite root when symlinks are not preserved', async () => {
    const { root, appMdc } = splitInstall()
    const alias = join(dirname(root), 'other/alias')
    mkdirSync(join(root, 'app'))
    linkPackage(join(root, 'app'), alias)
    const nuxt = await setupNuxt('after', appMdc)
    await expectMdcFrom(nuxt, 'app', alias, false)
  })

  it('uses the Nuxt root when Vite omits root', async () => {
    const { root, appMdc } = splitInstall()
    const nuxt = await setupNuxt('after', appMdc)
    nuxt.options.rootDir = root
    await expectMdcFrom(nuxt, 'app')
  })

  it('ignores a disabled MDC module after the active one', async () => {
    const { root, appMdc, contentMdc } = splitInstall()
    const nuxt = await setupNuxt('after', appMdc)
    await emitMdcDone(nuxt, contentMdc, true)
    await expectMdcFrom(nuxt, 'app', root)
  })

  it.each(['app', 'content'] as const)('prefers the %s MDC template over a duplicate registration', async (source) => {
    const { root, appMdc, contentMdc } = splitInstall()
    const selected = source === 'app' ? appMdc : contentMdc
    const other = source === 'app' ? contentMdc : appMdc
    const nuxt = await setupNuxt('before')
    nuxt.options.build.templates = [
      { filename: 'mdc-highlighter.mjs', options: { shikiPath: join(selected, 'dist/runtime/highlighter/shiki.js') } },
    ]
    nuxt.options.modulesDir = [join(other, 'node_modules')]
    await emitMdcDone(nuxt, other)
    await expectMdcFrom(nuxt, source, root)
  })

  it('prefers modulesDir over a duplicate MDC registration without templates', async () => {
    const { root, appMdc, contentMdc } = splitInstall()
    const nuxt = await setupNuxt('before', contentMdc)
    await emitMdcDone(nuxt, appMdc)
    await expectMdcFrom(nuxt, 'content', root)
  })

  it.each([false, true])('uses the first active MDC path when the first registration has disabled=%s', async (disabled) => {
    const { root, appMdc, contentMdc } = splitInstall()
    const nuxt = await setupNuxt('after')
    nuxt.options.build.templates = []
    nuxt.options.modulesDir = []
    await emitMdcDone(nuxt, contentMdc, disabled)
    await emitMdcDone(nuxt, appMdc)
    await expectMdcFrom(nuxt, disabled ? 'app' : 'content', root)
  })

  it('skips missing templates and relative paths before the first absolute MDC path', async () => {
    const { root, contentMdc } = splitInstall()
    const nuxt = await setupNuxt('after')
    nuxt.options.build.templates = []
    nuxt.options.build.templates.length++
    nuxt.options.modulesDir = []
    await emitMdcDone(nuxt, '@nuxtjs/mdc')
    await emitMdcDone(nuxt, contentMdc)
    await expectMdcFrom(nuxt, 'content', root)
  })

  it.each(['app', 'content'] as const)('uses the last MDC directory in modulesDir when %s is last', async (source) => {
    const { root, appMdc, contentMdc } = splitInstall()
    const nuxt = await setupNuxt('before')
    const dirs = source === 'app' ? [contentMdc, appMdc] : [appMdc, contentMdc]
    nuxt.options.modulesDir = dirs.map(dir => join(dir, 'node_modules'))
    nuxt.options.build.templates = []
    await expectMdcFrom(nuxt, source, root)
  })

  it.each(['package.json', 'installed directory'])('handles a disappearing %s during realpath resolution', async (target) => {
    const { root, appMdc } = splitInstall()
    const nuxt = await setupNuxt('after', appMdc)
    const viteRoot = join(root, 'app')
    const shadow = join(viteRoot, 'node_modules/@nuxtjs/mdc')
    mkdirSync(viteRoot)
    if (target === 'package.json') {
      createPackage(shadow, '@nuxtjs/mdc')
    }
    const missing = target === 'package.json' ? join(shadow, 'package.json') : appMdc
    const realpath = vi.mocked(realpathSync).mockImplementation((path) => {
      if (path === missing) {
        throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' })
      }
      return fs.realpathSync(path)
    })
    onTestFinished(() => {
      realpath.mockReset()
    })
    await expectMdcFrom(nuxt, 'app', viteRoot)
    expect(realpath).toHaveBeenCalledWith(missing)
  })

  it.each([true, false])('respects preserveSymlinks=%s when both paths point to the same MDC', async (preserveSymlinks) => {
    const { root, appMdc, contentMdc } = linkedContent()
    createPackage(appMdc, '@nuxtjs/mdc')
    linkPackage(appMdc, contentMdc)
    const nuxt = await setupNuxt('after', appMdc)
    const config: ViteConfig = { root, resolve: { preserveSymlinks }, vue: { template: { compilerOptions: {} } } }

    await nuxt.callHook('vite:extend', { nuxt, config })
    expect(config.optimizeDeps?.include).toContain(preserveSymlinks ? '@nuxtjs/mdc > debug' : '@nuxt/content > @nuxtjs/mdc > debug')
  })

  it('matches the real path reported by Nuxt when Vite preserves both symlinks', async () => {
    const { root, appMdc, contentMdc } = linkedContent()
    const installed = join(root, 'store/mdc')
    createPackage(installed, '@nuxtjs/mdc')
    createPackage(contentMdc, '@nuxtjs/mdc')
    linkPackage(installed, appMdc)
    const nuxt = await setupNuxt('after', installed)
    const config: ViteConfig = { root, resolve: { preserveSymlinks: true }, vue: { template: { compilerOptions: {} } } }

    await nuxt.callHook('vite:extend', { nuxt, config })
    expect(config.optimizeDeps?.include).toContain('@nuxtjs/mdc > debug')
  })

  it('keeps the only resolvable MDC chain when Nuxt has no installation path', async () => {
    const { root, appMdc } = linkedContent()
    createPackage(appMdc, '@nuxtjs/mdc')
    const nuxt = await setupNuxt()
    const config: ViteConfig = { root, optimizeDeps: { include: ['@nuxtjs/mdc > debug'] } }

    await nuxt.callHook('vite:extend', { nuxt, config })
    expect(config.optimizeDeps?.include).toEqual(['@nuxtjs/mdc > debug', '@nuxt/content > slugify'])
  })

  it('keeps bare slugify and nonstandard MDC prefixes intact', async () => {
    const nuxt = await setupNuxt()
    const entries = ['slugify', '@nuxtjs/mdc>debug', ' @nuxtjs/mdc > debug']
    const config: ViteConfig = { optimizeDeps: { include: [...entries] } }

    await nuxt.callHook('vite:extend', { nuxt, config })
    expect(config.optimizeDeps?.include).toEqual([...entries, '@nuxt/content > slugify'])
  })

  it('preserves unrelated entries and the order of existing chains', async () => {
    const nuxt = await setupNuxt()
    const config: ViteConfig = {
      optimizeDeps: {
        include: [
          '@nuxt/content > @nuxtjs/mdc > debug',
          'other > @nuxtjs/mdc > debug',
          '@nuxtjs/mdc > debug',
          '@nuxt/content > slugify',
          '@nuxtjs/mdc > unified > extend',
          'other > @nuxtjs/mdc > debug',
        ],
      },
    }

    await nuxt.callHook('vite:extend', { nuxt, config })

    expect(config.optimizeDeps?.include).toEqual([
      '@nuxt/content > @nuxtjs/mdc > debug',
      'other > @nuxtjs/mdc > debug',
      '@nuxt/content > slugify',
      '@nuxt/content > @nuxtjs/mdc > unified > extend',
      'other > @nuxtjs/mdc > debug',
    ])
  })
})
