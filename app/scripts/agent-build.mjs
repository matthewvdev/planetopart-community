import { rolldown } from 'rolldown'
import { fileURLToPath } from 'node:url'
import { mkdir, readFile, writeFile } from 'node:fs/promises'

export async function localServerSource() {
  const input = fileURLToPath(new URL('agent-stdio.mjs', import.meta.url))
  const bundle = await rolldown({ input, platform: 'node', external: [/^node:/] })
  try {
    const { output } = await bundle.generate({ format: 'es', codeSplitting: false })
    if (output.length !== 1) throw Error('Expected a single file for the local MCP server.')
    const licenses = await Promise.all(['./mcp-header.txt', '../../LICENSE'].map((entry) =>
      readFile(new URL(entry, import.meta.url), 'utf8')
    ))
    return licenses[0] + '\n/*\n' + licenses[1] + '\n*/\n' + '// PlaneToPart · local MCP server · run with Node.js 22 or later\n' + output[0].code
  } finally {
    await bundle.close()
  }
}

export async function writeAgent() {
  const dir = new URL('../dist/connect/', import.meta.url)
  await mkdir(dir, { recursive: true })
  await writeFile(new URL('planetopart.mjs', dir), await localServerSource())
}
