import type { AnyComarkContent, ContentHub } from 'comark-content'

/**
 * What `createNuxtContent()` returns on the server: one instance, or a hub of named instances.
 * `ContentHub<any>`: its `query` is invariant in T, so a hub over a mutable array isn't a `ContentHub<readonly AnyComarkContent[]>`.
 */
export type ContentSurface = AnyComarkContent | ContentHub<any>

export function isHub(content: unknown): content is ContentHub<any> {
  return !!content && typeof content === 'object' && typeof (content as ContentHub).from === 'function'
}

export function instancesOf(content: ContentSurface): AnyComarkContent[] {
  return isHub(content) ? [...content.instances] : [content]
}
