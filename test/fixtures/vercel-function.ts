import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

/** Start the Vercel function of the build in `outputDir` alone, without its static files. */
export async function startVercelFunction(outputDir: string, env: Record<string, string> = {}) {
  // Nitro 2 writes a Node handler to `__fallback.func`, Nitro 3 a web handler to `__server.func`.
  const nitro2Entry = join(outputDir, 'functions/__fallback.func/index.mjs')
  const entry = existsSync(nitro2Entry) ? nitro2Entry : join(outputDir, 'functions/__server.func/index.mjs')
  const fn = spawn(process.execPath, ['--input-type=module', '-e', `
    import { createServer } from 'node:http'
    const { default: handler } = await import(${JSON.stringify(pathToFileURL(entry).href)})
    const fetchHandler = async (req, res) => {
      const body = ['GET', 'HEAD'].includes(req.method) ? undefined : req
      const response = await handler.fetch(new Request('http://' + req.headers.host + req.url, { method: req.method, headers: req.headers, body, duplex: 'half' }))
      res.writeHead(response.status, Object.fromEntries(response.headers))
      res.end(Buffer.from(await response.arrayBuffer()))
    }
    const server = createServer(typeof handler === 'function' ? handler : fetchHandler).listen(0, () => console.log('port=' + server.address().port))
  `], { env: { ...process.env, ...env } })
  let output = ''
  fn.stderr!.on('data', data => output += data)
  const port = await new Promise<string>((resolve, reject) => {
    fn.stdout!.on('data', (data) => {
      output += data
      // Matched on the whole output with its newline: a chunk may end inside the line.
      const match = output.match(/port=(\d+)\n/)
      if (match) resolve(match[1]!)
    })
    fn.once('exit', code => reject(new Error(`The Vercel function exited with code ${code}: ${output}`)))
  })
  return {
    url: `http://localhost:${port}`,
    output: () => output,
    stop: () => fn.kill(),
  }
}
