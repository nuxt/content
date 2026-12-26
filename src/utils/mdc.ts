import { existsSync, readFileSync, realpathSync } from 'node:fs'
import type { MdcConfig, ModuleOptions as MDCModuleOptions } from '@nuxtjs/mdc'
import type { Nuxt, ViteConfig } from '@nuxt/schema'
import { createJiti } from 'jiti'
import { basename, dirname, isAbsolute, join, resolve } from 'pathe'
import type { ModuleOptions } from '../types'
import { setMdcConfigResolver } from './content'

export async function configureMDCModule(contentOptions: ModuleOptions, nuxt: Nuxt) {
  const mdcOptions = (nuxt.options as unknown as { mdc: MDCModuleOptions }).mdc
  contentOptions.renderer.alias = {
    ...(mdcOptions?.components?.map || {}),
    ...(contentOptions.renderer.alias || {}),
  }

  // Provide a lazy resolver for mdc configs. When the highlighter needs
  // configs it fires mdc:configSources to collect paths from all modules
  // (including file-based configs registered by @nuxtjs/mdc), then imports
  // them. This avoids any dependency on modules:done hook ordering.
  let _configs: MdcConfig[] | undefined
  setMdcConfigResolver(async () => {
    if (!_configs) {
      const paths: string[] = []
      await nuxt.callHook('mdc:configSources', paths)
      const jiti = createJiti(nuxt.options.rootDir)
      _configs = paths.length
        ? await Promise.all(paths.map(path => jiti.import(path).then(m => (m as { default: MdcConfig }).default || m)))
        : []
    }
    return _configs
  })

  let installedMdcPath: string | undefined
  nuxt.hook('module:done', ({ name, meta, path }) => {
    const isMdc = meta?.name === '@nuxtjs/mdc' || name === '@nuxtjs/mdc'
    if (!installedMdcPath && !meta?.disabled && isMdc && typeof path === 'string' && isAbsolute(path)) {
      installedMdcPath = path
    }
  })

  // Wait for MDC to register its Vite hook when moduleDependencies installs it after Content.
  nuxt.hook('modules:done', () => {
    nuxt.hook('vite:extend', ({ config }) => {
      config.optimizeDeps ||= {}
      config.optimizeDeps.include ||= []

      const mdcPrefix = shouldPrefixMdc(nuxt, config, installedMdcPath)
        ? '@nuxt/content > @nuxtjs/mdc > '
        : '@nuxtjs/mdc > '
      const slugify = '@nuxt/content > slugify'
      const seen = new Set<string>()
      config.optimizeDeps.include = [...config.optimizeDeps.include, slugify].flatMap((id) => {
        const dep = id.replace(/^@nuxtjs\/mdc > /, mdcPrefix)
        if (seen.has(dep) && (dep === slugify || dep.startsWith(mdcPrefix))) {
          return []
        }
        seen.add(dep)
        return dep
      })
    })
  })
}

function shouldPrefixMdc(nuxt: Nuxt, config: ViteConfig, installedMdcPath?: string) {
  const root = config.root || nuxt.options.rootDir
  if (!root) {
    return true
  }
  const rawRoot = resolve(root)
  const preserveSymlinks = Boolean(config.resolve?.preserveSymlinks)
  const viteRoot = preserveSymlinks ? rawRoot : safeRealpath(rawRoot) ?? rawRoot
  const rootMdcDir = resolvePackageDir('@nuxtjs/mdc', viteRoot, preserveSymlinks)
  if (!rootMdcDir) {
    return true
  }

  // Linked Content can resolve a different copy of MDC than the one Nuxt installed.
  const contentDir = resolvePackageDir('@nuxt/content', viteRoot, preserveSymlinks)
  const contentMdcDir = contentDir && resolvePackageDir('@nuxtjs/mdc', contentDir, preserveSymlinks)
  if (rootMdcDir === contentMdcDir) {
    return true
  }
  const installedMdcDir = findInstalledMdcDir(nuxt, installedMdcPath)
  if (!installedMdcDir) {
    // Keep the app's resolvable MDC chain if we can't identify the installed copy.
    return false
  }

  // Nuxt may already have resolved the symlink. Prefer an exact match when Vite keeps links.
  const keepLinks = preserveSymlinks && (rootMdcDir === installedMdcDir || contentMdcDir === installedMdcDir)
  const installed = keepLinks ? installedMdcDir : safeRealpath(installedMdcDir)
  if (!installed) {
    return false
  }
  const sameDir = (dir?: string) => !!dir && (keepLinks ? dir : safeRealpath(dir)) === installed
  return !sameDir(rootMdcDir) || sameDir(contentMdcDir)
}

function safeRealpath(path: string) {
  try {
    return realpathSync(path)
  }
  catch {
    return undefined
  }
}

function* parentDirs(dir: string) {
  while (true) {
    yield dir
    const parent = dirname(dir)
    if (parent === dir) {
      return
    }
    dir = parent
  }
}

// Vite resolves each part of a nested include from the previous package's directory.
function resolvePackageDir(name: string, from: string, preserveSymlinks: boolean) {
  for (const dir of parentDirs(from)) {
    const file = join(dir, 'node_modules', name, 'package.json')
    if (existsSync(file)) {
      const resolved = preserveSymlinks ? file : safeRealpath(file)
      if (resolved) {
        return dirname(resolved)
      }
    }
  }
}

function isMdcDir(dir: string) {
  try {
    return JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')).name === '@nuxtjs/mdc'
  }
  catch {
    return false
  }
}

function findMdcPackageDir(path: unknown) {
  if (typeof path === 'string' && isAbsolute(path)) {
    for (const dir of parentDirs(dirname(path))) {
      if (isMdcDir(dir)) {
        return dir
      }
    }
  }
}

function findInstalledMdcDir(nuxt: Nuxt, path?: string) {
  // MDC creates templates during setup, even when a layer registers it as a function.
  const templates = nuxt.options.build?.templates || []
  const filenames = ['mdc-highlighter.mjs', 'mdc-imports.mjs', 'mdc-configs.mjs']
  for (const template of [...templates].reverse()) {
    if (!template?.filename || !filenames.includes(template.filename)) {
      continue
    }
    const options = template.options as { shikiPath?: unknown } | undefined
    const dir = findMdcPackageDir(options?.shikiPath) || findMdcPackageDir(template._path)
    if (dir) {
      return dir
    }
  }

  // Nuxt fires module:done for duplicates, but only adds installed modules to modulesDir.
  for (const dir of [...nuxt.options.modulesDir].reverse()) {
    if (basename(dir) === 'node_modules' && isMdcDir(dirname(dir))) {
      return dirname(dir)
    }
  }

  return findMdcPackageDir(path)
}
