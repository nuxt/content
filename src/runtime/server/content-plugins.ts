import type { ContentPlugin } from 'comark-content'

/**
 * `#content/server-plugins`: the plugins the module adds to every server instance, none by default.
 * The v3 compatibility layer aliases it to its own.
 */
export function serverPlugins(): ContentPlugin<any>[] {
  return []
}
