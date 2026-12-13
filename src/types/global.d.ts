interface Window {
  sendNavigateMessageInPreview: (path: string, navigate: boolean) => void
}

interface ImportMeta {
  readonly preview?: boolean
}

declare module '#content/manifest' {
  export const clientDatabaseCache: boolean
  const manifest: Record<string, unknown>
  const checksums: Record<string, string>
  const checksumsStructure: Record<string, string>
  const tables: Record<string, string>

  export { manifest as default, checksums, checksumsStructure, tables }
}

declare module '#content/components' {
  export const globalComponents: string[]
  export const localComponents: string[]
  export const localComponentLoaders: Record<string, import('vue').AsyncComponentLoader>
}

declare module '#content/dump' {
  export const dump: string
}

declare module '#content/adapter' {
  import type { DatabaseAdapter } from './database'

  const adapter: DatabaseAdapter

  export { adapter as default }
}

declare module '#content/local-adapter' {
  import type { DatabaseAdapter } from './database'

  const adapter: DatabaseAdapter

  export { adapter as default }
}

declare module '#content/server-fetch' {
  export const serverFetchContent: import('../runtime/internal/api').ContentFetch
}

declare module '#content/collections' {
  export const collections: Record<string, unknown>
}

declare module '#content/preview' {
  import type { CollectionInfo } from './collection'

  export const collections: Record<string, CollectionInfo>
  export const gitInfo: GitInfo
  export const appConfigSchema: Record<string, unknown>
}

declare module '#content/dump' {
  export const dump: string
}
