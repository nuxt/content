// @vitest-environment node

import fs from 'node:fs/promises'
import { join } from 'node:path'
import { createResolver } from '@nuxt/kit'
import { $fetch, setup, useTestContext } from '@nuxt/test-utils/e2e'
import { afterAll, expect, test } from 'vitest'
import { decompressSQLDump } from '../src/runtime/internal/dump'

const resolver = createResolver(import.meta.url)
const dumpRoute = '/__nuxt_content/content/sql_dump.txt'

async function cleanup() {
  await fs.rm(resolver.resolve('./fixtures/basic-production/node_modules'), { recursive: true, force: true })
  await fs.rm(resolver.resolve('./fixtures/basic-production/.nuxt'), { recursive: true, force: true })
  await fs.rm(resolver.resolve('./fixtures/basic-production/.data'), { recursive: true, force: true })
}

await cleanup()
afterAll(async () => {
  await cleanup()
})

await setup({
  rootDir: resolver.resolve('./fixtures/basic-production'),
  dev: false,
  nuxtConfig: { routeRules: { [dumpRoute]: { prerender: false } } },
})

test('serves the collection dump when its route is excluded from prerendering', async () => {
  expect(useTestContext().nuxt?.options.routeRules?.[dumpRoute]?.prerender).toBe(false)

  const buildDir = useTestContext().nuxt!.options.buildDir
  const staticDump = join(buildDir, 'output', 'public', dumpRoute)
  await expect(fs.access(staticDump)).rejects.toMatchObject({ code: 'ENOENT' })

  const dump = await $fetch<string>(dumpRoute, { responseType: 'text' })
  const statements = await decompressSQLDump(dump)
  expect(statements.some(statement => statement.includes('Home page'))).toBe(true)
})
