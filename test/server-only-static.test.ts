import { existsSync } from 'node:fs'
import type { Server } from 'node:http'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, describe, it, expect } from 'vitest'
import { chromium, type Browser } from 'playwright-core'
import { setup, useTestContext } from '@nuxt/test-utils/e2e'
import type { ContentClient } from 'comark-content/client'
import { serveStatic } from './fixtures/static-server'

describe('server-only mode, on a static host', async () => {
  await setup({
    rootDir: fileURLToPath(new URL('./fixtures/basic', import.meta.url)),
    nuxtConfig: {
      // v4, as Docus: with v3, the app never mounts in the SPA shell.
      content: { mode: 'server-only', compatibilityVersion: 4 },
      nitro: { preset: 'static' },
    },
    server: false,
  })

  let publicDir: string
  let server: Server
  let url: string
  let browser: Browser

  beforeAll(async () => {
    publicDir = join(useTestContext().nuxt!.options.nitro.output!.dir!, 'public')
    server = serveStatic(publicDir)
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
    url = `http://127.0.0.1:${(server.address() as { port: number }).port}`
    browser = await chromium.launch()
  })

  afterAll(async () => {
    await browser?.close()
    server?.close()
  })

  it('publishes the navigation only', () => {
    expect(existsSync(join(publicDir, '__nuxt_content/navigation.json'))).toBe(true)
    expect(existsSync(join(publicDir, '__nuxt_content/manifest.json'))).toBe(false)
  })

  it('reads the navigation and a missing document in an SPA fallback', { timeout: 30_000 }, async () => {
    const page = await browser.newPage()
    const errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    await page.goto(`${url}/200.html`)
    await page.waitForFunction(() => '__content' in window)

    expect(await page.evaluate(() => (window as unknown as { __content: ContentClient }).__content.navigation())).toMatchObject([{ path: '/', title: 'Basic' }])
    expect(await page.evaluate(() => (window as unknown as { __content: ContentClient }).__content.get('/nope'))).toBeNull()
    expect(errors).toEqual([])
    await page.close()
  })
})
