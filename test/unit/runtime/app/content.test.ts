import { expect, it, vi } from 'vitest'
import { createNuxtContent } from '../../../../src/runtime/app/content'

const $fetch = vi.hoisted(() => vi.fn())
vi.mock('#imports', () => ({ $fetch }))

it('reads from a custom endpoint instead of the browser snapshot', async () => {
  const content = createNuxtContent({ basePath: '/preview/42' })
  await content.get('/guide')
  expect($fetch).toHaveBeenCalledWith('/preview/42/get/guide', expect.anything())
})
