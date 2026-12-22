import { defineConfig } from 'vitest/config'

export default defineConfig({
  // Nitro defines `import.meta.content`; unit tests import runtime files without Nitro.
  define: {
    'import.meta.content.payloadExtraction': 'false',
    'import.meta.content.anchorLinks': '[]',
  },
})
