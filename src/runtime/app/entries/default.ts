import type { ContentClient } from 'comark-content/client'
import { createContentClient } from 'comark-content/client'
// Imported explicitly: Nuxt doesn't auto-import into `node_modules`.
import { $fetch } from '#imports'
import { CONTENT_BASE_PATH } from '../../shared/constants'

// The app reads through the server.
// Annotated so the published declaration keeps the `ContentClient` type: inferred, it is emitted as `any` and `content.get()` loses the generated content types.
export const content: ContentClient = createContentClient({ basePath: CONTENT_BASE_PATH, fetch: $fetch })
