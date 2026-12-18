import { existsSync } from 'node:fs'
import { getLayerDirectories, resolveAlias } from '@nuxt/kit'
import type { Nuxt } from '@nuxt/schema'
import { resolve } from 'pathe'
import { glob } from 'tinyglobby'
import { hasProtocol, joinURL, withLeadingSlash, withTrailingSlash } from 'ufo'
import { hash } from 'ohash'

export interface PublicAssetLinks {
  files: Set<string>
  baseURL: string
  checksum: string
}

export function getPublicAssetDirectories(nuxt: Nuxt, publicAssets = nuxt.options.nitro?.publicAssets || []) {
  const { rootDir, srcDir, serverDir, alias, nitro } = nuxt.options
  const layers = nuxt.options._layers ? getLayerDirectories(nuxt) : []
  const roots = layers.map(layer => ({ dir: layer.public, baseURL: '/' }))
  for (const asset of publicAssets) {
    if (!asset) continue
    const { dir, baseURL = '/' } = asset
    if (!dir || hasProtocol(baseURL, { acceptRelative: true })) continue
    const resolved = resolveAlias(dir, alias)
    const source = resolve(rootDir, srcDir, nitro?.srcDir || serverDir, resolved)
    roots.push({ dir: existsSync(source) ? source : resolve(rootDir, resolved), baseURL })
  }

  return roots
}

export async function getPublicAssetLinks(nuxt: Nuxt, roots = getPublicAssetDirectories(nuxt)): Promise<PublicAssetLinks> {
  // Only enumerate configured public directories. Markdown hrefs never access the filesystem.
  const paths = await Promise.all(roots.map(async ({ dir, baseURL }) => {
    if (!dir || !existsSync(dir)) return []
    const files = await glob('**/*', { cwd: dir, dot: true, followSymbolicLinks: false })
    return files.map(file => joinURL(withLeadingSlash(baseURL), file))
  }))

  const files = new Set(paths.flat())
  const baseURL = withTrailingSlash(nuxt.options.app?.baseURL || '/')
  return { files, baseURL, checksum: hash({ files: [...files].sort(), baseURL }) }
}

export function resolvePublicAssetLink(href: string, assets: PublicAssetLinks): string | undefined {
  if (!href.startsWith('/') || hasProtocol(href, { acceptRelative: true })) return
  const path = href.split(/[?#]/, 1)[0]!
  // Nuxt routes are app-relative. A link already including the app base can also be written explicitly.
  try {
    if (path.startsWith(assets.baseURL)) {
      const appPath = withLeadingSlash(path.slice(assets.baseURL.length))
      if (assets.files.has(decodeURIComponent(appPath))) {
        return href
      }
    }
    if (assets.files.has(decodeURIComponent(path))) {
      return joinURL(assets.baseURL, href)
    }
  }
  catch {
    // Keep malformed escapes as authored; they cannot identify a known public asset.
  }
}
