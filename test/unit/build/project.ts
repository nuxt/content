import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { loadNuxtConfig } from '@nuxt/kit'
import type { Nuxt } from 'nuxt/schema'
import { onTestFinished } from 'vitest'

/** A project extending `./layer`, with the given empty files. Removed when the test finishes. */
export async function createProject(files: string[]) {
  const rootDir = mkdtempSync(join(tmpdir(), 'content-entry-'))
  onTestFinished(() => rmSync(rootDir, { recursive: true, force: true }))
  for (const file of ['nuxt.config.ts', 'layer/nuxt.config.ts', ...files]) {
    mkdirSync(dirname(join(rootDir, file)), { recursive: true })
    writeFileSync(join(rootDir, file), file === 'nuxt.config.ts' ? `export default { extends: ['./layer'] }` : `export default {}`)
  }
  return { rootDir, nuxt: { options: await loadNuxtConfig({ cwd: rootDir }) } as Nuxt }
}
