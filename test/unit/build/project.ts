import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { loadNuxtConfig } from '@nuxt/kit'
import type { Nuxt } from 'nuxt/schema'
import { onTestFinished, vi } from 'vitest'

/** A project extending `./layer`, with the given empty files. Removed when the test finishes. */
export async function createProject(files: string[]) {
  // `loadNuxtConfig()` resolves symlinks, and `tmpdir()` is one on macOS (`/tmp` -> `/private/tmp`):
  // resolve it here too, so the paths it returns match the ones a test builds from `rootDir`.
  const rootDir = realpathSync(mkdtempSync(join(tmpdir(), 'content-entry-')))
  onTestFinished(() => rmSync(rootDir, { recursive: true, force: true }))
  for (const file of ['nuxt.config.ts', 'layer/nuxt.config.ts', ...files]) {
    mkdirSync(dirname(join(rootDir, file)), { recursive: true })
    writeFileSync(join(rootDir, file), file === 'nuxt.config.ts' ? `export default { extends: ['./layer'] }` : `export default {}`)
  }
  const nuxt = { options: await loadNuxtConfig({ cwd: rootDir }) } as Nuxt
  nuxt.hook = vi.fn()
  return { rootDir, nuxt }
}
