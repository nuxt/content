import { rm, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { describe, it, expect } from 'vitest'
import { setup, $fetch, getServerLogs, stopServer } from '@nuxt/test-utils/e2e'

describe('dev', async () => {
  await setup({
    rootDir: fileURLToPath(new URL('../fixtures/basic', import.meta.url)),
    dev: true,
  })

  // Dev requests reach the module process, which has no snapshot to load: it reads the source.
  it('reads a document from the source without a snapshot warning', async () => {
    const doc = await $fetch<{ meta: { title: string } }>('/__nuxt_content/get/')
    expect(doc.meta.title).toBe('Hello')
    expect(getServerLogs().join('\n')).not.toContain('loading the parsed snapshot for "content" failed')
  })

  // Server code reads the Nitro `content` instance, which must follow file changes like the module process does.
  it('updates server-side `content` reads when a file is added, changed and removed', async () => {
    const file = fileURLToPath(new URL('../fixtures/basic/content/dev-watch.md', import.meta.url))
    const title = () => $fetch<{ title: string | null }>('/api/doc?path=/dev-watch').then(doc => doc.title)
    // Start the Nitro instance before the file exists, so it can't see it on its first read.
    expect(await title()).toBe(null)
    try {
      await writeFile(file, '# Added\n')
      await expect.poll(title, { timeout: 10_000 }).toBe('Added')
      await writeFile(file, '# Changed\n')
      await expect.poll(title, { timeout: 10_000 }).toBe('Changed')
    }
    finally {
      await rm(file, { force: true })
    }
    await expect.poll(title, { timeout: 10_000 }).toBe(null)
  }, 40_000)

  // Rollup warns about every unused auto-import of an external module when `#imports` is imported dynamically.
  // Keep this test last: it stops the server to flush its output.
  it('builds the Nitro server without unused import warnings', async () => {
    await stopServer()
    expect(getServerLogs().join('\n')).not.toContain('but never used in')
  })
})
