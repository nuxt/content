import type { JsonSchema } from 'comark-content'

/** Shape of a v3 collection `source` descriptor, once normalized to an object. */
export interface SourceDescriptor {
  include: string
  exclude?: string[]
  prefix?: string
  cwd?: string
  repository?: string
}

/** A descriptor whose local `cwd` is absolute (unset for `repository` sources). */
export interface ResolvedSourceDescriptor extends SourceDescriptor {
  cwd?: string
}

/**
 * A v3 collection reduced to plain, JSON-serializable data: its converted schema
 * and source descriptors with every local `cwd` already resolved to an absolute
 * path. Produced at build time (where the config can use `useNuxt()` and other
 * build-only APIs) and turned into sources at runtime.
 */
export interface ResolvedContentCollection {
  type: 'page' | 'data'
  schema?: JsonSchema
  sources: ResolvedSourceDescriptor[]
}

export type ResolvedContentCollections = Record<string, ResolvedContentCollection>
