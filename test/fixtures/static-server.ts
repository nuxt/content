import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { extname, join, resolve, sep } from 'node:path'

const TYPES: Record<string, string> = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.wasm': 'application/wasm',
}

/**
 * A static host: files from `dir`, `index.html` for directories, 404 for anything else, including paths outside `dir`.
 * With `fallback`, other `GET` requests go to that origin, as a CDN in front of a function.
 */
export function serveStatic(dir: string, fallback?: string) {
  const root = resolve(dir)
  return createServer(async (req, res) => {
    const pathname = decodeURIComponent(new URL(req.url!, 'http://localhost').pathname)
    const path = resolve(root, `.${pathname}`)
    if (path === root || path.startsWith(root + sep)) {
      for (const file of [path, join(path, 'index.html')]) {
        try {
          const body = await readFile(file)
          res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' })
          return res.end(body)
        }
        catch {
          // Not this candidate.
        }
      }
    }
    if (fallback) {
      const response = await fetch(`${fallback}${req.url}`, { redirect: 'manual' })
      // `fetch()` already decoded the body.
      res.writeHead(response.status, Object.fromEntries([...response.headers].filter(([name]) => name !== 'content-encoding' && name !== 'content-length')))
      return res.end(Buffer.from(await response.arrayBuffer()))
    }
    res.writeHead(404).end()
  })
}
