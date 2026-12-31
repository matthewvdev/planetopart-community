// PlaneToPart local MCP transport. Node 22 or newer. Only reads JSON-RPC
// from stdin and writes replies to stdout. No network requests or project access.
import { fromText, maxRequest, trustedAddress } from '../../cloud/mcp.mjs'

const editor = new URL(process.env.PTP_EDITOR_URL || 'http://127.0.0.1:5173/')
if (!trustedAddress(editor, editor.origin) || editor.hash || editor.search) {
  throw Error('PTP_EDITOR_URL must be an HTTPS editor or loopback URL without query or fragment.')
}
const reply = (body) =>
  new Promise((resolve, reject) => {
    process.stdout.write(JSON.stringify(body) + '\n', (error) => (error ? reject(error) : resolve()))
  })

let pending = Buffer.alloc(0)
let overflow = false
for await (const chunk of process.stdin) {
  let start = 0
  while (start < chunk.length) {
    const end = chunk.indexOf(10, start)
    const piece = chunk.subarray(start, end < 0 ? chunk.length : end)
    if (pending.length + piece.length > maxRequest) overflow = true
    if (!overflow) pending = Buffer.concat([pending, piece])
    if (end < 0) break
    if (overflow)
      await reply({ jsonrpc: '2.0', error: { code: -32600, message: 'Keep each request under 96 KiB.' } })
    else if (pending.length) {
      try {
        const { body } = await fromText(new TextDecoder('utf8', { fatal: true }).decode(pending), editor.href)
        if (body) await reply(body)
      } catch {
        await reply({
          jsonrpc: '2.0',
          error: { code: -32700, message: 'Send one UTF-8 JSON request per line.' },
        })
      }
    }
    pending = Buffer.alloc(0)
    overflow = false
    start = end + 1
  }
}
