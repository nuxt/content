import type { MediaMethods } from 'comark-content/plugins/media'
import type { ContentSurface } from './instances'

/** The response serving a media file of `content`, or nothing when the path isn't one. */
export async function mediaResponse(content: ContentSurface & Partial<MediaMethods>, method: string, pathname: string) {
  if (!content.media || (method !== 'GET' && method !== 'HEAD')) return

  const info = content.stat(pathname.replace('/media', ''))
  if (info?.meta.kind !== 'media') return

  const body = await content.media.get(info.meta.key)
  if (body == null) return

  return new Response(method === 'HEAD' ? null : body as BodyInit, {
    headers: info.meta.type ? { 'content-type': info.meta.type } : undefined,
  })
}
