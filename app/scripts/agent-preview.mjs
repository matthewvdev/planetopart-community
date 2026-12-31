import { Readable } from 'node:stream'
import { mcp } from '../../cloud/mcp.mjs'

// Vite preview and dev use the production request handler, bound to loopback.
// The hosted version uses the Worker, never an emulation of the cloud library.
function install(server) {
  server.middlewares.use(async (req, res, next) => {
    if (req.url === '/connect/planetopart.mjs' && req.method === 'GET') {
      if (!server.moduleGraph) return next()
      const { localServerSource } = await import('./agent-build.mjs')
      res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-store' })
      res.end(await localServerSource())
      return
    }
    if (!/^\/mcp\/?(\?|$)/.test(req.url || '')) return next()
    if (!/^(127\.0\.0\.1|localhost|\[::1\])(:\d{1,5})?$/.test(req.headers.host || '')) {
      res.writeHead(403)
      res.end('Use the loopback address.')
      return
    }
    try {
      const init = { method: req.method, headers: req.headers }
      if (req.method === 'POST') Object.assign(init, { body: Readable.toWeb(req), duplex: 'half' })
      const url = (req.socket.encrypted ? 'https://' : 'http://') + req.headers.host + req.url
      const result = await mcp(new Request(url, init))
      res.writeHead(result.status, Object.fromEntries(result.headers))
      res.end(new Uint8Array(await result.arrayBuffer()))
    } catch {
      if (!res.headersSent) res.writeHead(400)
      res.end()
    }
  })
}
export const agentPreview = {
  name: 'planetopart-agent',
  configureServer: install,
  configurePreviewServer: install,
}
