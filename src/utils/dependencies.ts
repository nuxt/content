import { addDependency } from 'nypm'
import { resolvePackageJSON } from 'pkg-types'
import { hasTTY, isCI } from 'std-env'
import { logger } from './dev'
import nuxtContentContext from './context'
import { tryUseNuxt } from '@nuxt/kit'

export async function isPackageInstalled(packageName: string) {
  // Resolve relative to @nuxt/content's own location so the check survives
  // pnpm's `enableGlobalVirtualStore`, where dependencies declared by
  // @nuxt/content (e.g. zod) aren't reachable from the user's project root
  // and a plain dynamic import would fail.
  try {
    await resolvePackageJSON(packageName, { from: import.meta.url })
    return true
  }
  catch {
    return false
  }
}

export async function ensurePackageInstalled(pkg: string) {
  if (!await isPackageInstalled(pkg)) {
    logger.error(`Nuxt Content requires \`${pkg}\` module to operate.`)

    const confirm = hasTTY && !isCI
      ? await logger.prompt(`Do you want to install \`${pkg}\` package?`, {
          type: 'confirm',
          name: 'confirm',
          initial: true,
        })
      : false

    if (!confirm) {
      logger.error(`Nuxt Content requires \`${pkg}\` module to operate. Please install \`${pkg}\` package manually and try again. \`npm install ${pkg}\``)
      process.exit(1)
    }

    try {
      await addDependency(pkg, {
        cwd: tryUseNuxt()?.options.rootDir,
      })
    }
    catch (error) {
      // Some package managers exit non-zero after the package was added,
      // e.g. pnpm >= 10 with ERR_PNPM_IGNORED_BUILDS when build scripts are not approved.
      if (!await isPackageInstalled(pkg)) {
        throw error
      }
      logger.warn(`\`${pkg}\` was installed, but the package manager reported an error. If you use pnpm, you may need to run \`pnpm approve-builds\`.`)
    }
  }
}

export function isNodeSqliteAvailable() {
  try {
    const module = globalThis.process?.getBuiltinModule?.('node:sqlite')

    if (module) {
      // When using the SQLite Node.js prints warnings about the experimental feature
      // This is workaround to surpass the SQLite warning
      // Inspired by Yarn https://github.com/yarnpkg/berry/blob/182046546379f3b4e111c374946b32d92be5d933/packages/yarnpkg-pnp/sources/loader/applyPatch.ts#L307-L328
      const originalEmit = process.emit
      // @ts-expect-error - TS complains about the return type of originalEmit.apply
      process.emit = function (...args) {
        const name = args[0]
        const data = args[1] as { name: string, message: string }
        if (
          name === `warning`
          && typeof data === `object`
          && data.name === `ExperimentalWarning`
          && data.message.includes(`SQLite is an experimental feature`)
        ) {
          return false
        }
        return originalEmit.apply(process, args as unknown as Parameters<typeof process.emit>)
      }

      return true
    }

    return false
  }
  catch {
    return false
  }
}

export async function initiateValidatorsContext() {
  if (await isPackageInstalled('valibot') && await isPackageInstalled('@valibot/to-json-schema')) {
    nuxtContentContext().set('valibot', await import('./schema/valibot'))
  }
  if (await isPackageInstalled('zod')) {
    if (await isPackageInstalled('zod-to-json-schema')) {
      nuxtContentContext().set('zod3', await import('./schema/zod3'))
    }
    try {
      nuxtContentContext().set('zod4', await import('./schema/zod4'))
    }
    catch {
      // Zod v3 installations without the `zod/v4` subpath
    }
  }
}
