import { compileRecipe, type Plan, type Recipe } from './recipe.ts'
import { parseDraft, readLimited } from './transfer.ts'

const version = '2026-07-28'
const expected = ['list_examples', 'create_example', 'create_model', 'inspect_model', 'revise_model']
const metadata = {
  'io.modelcontextprotocol/clientInfo': { name: 'planetopart-editor', version: '1.0' },
  'io.modelcontextprotocol/clientCapabilities': {},
  'io.modelcontextprotocol/protocolVersion': version,
}
const catalogError =
  'The server answered, but its tool list is incompatible. Check the editor and server versions.'
const draftError = 'The tools responded, but the sample did not produce a four-part dial with linked holes.'
const unavailable = 'Server unavailable. Try a sample offline or paste a draft.'
const busy = 'Too many requests. Try again in a minute or open the offline example.'
class ProbeError extends Error {}

function matchesDial(plan: Plan, shaft: number) {
  return (
    plan.bodies === 4 &&
    plan.values.get('shaft') === shaft &&
    plan.values.get('bore') === shaft + 0.5 &&
    ['fit', 'socket'].every((id) => plan.doc.features.some((f) => f.id === id && f.w === shaft + 0.5))
  )
}

export type ProbeResult = { model: Recipe; error?: never } | { model?: never; error: string }

// Test only an explicit public example. Never send an open drawing, cookies,
// draft link, current project URL or user text to diagnose a connection.
export async function checkConnection(base: string, send: typeof fetch = fetch): Promise<ProbeResult> {
  try {
    const signal = AbortSignal.timeout(10000)
    const call = async (id: number, method: 'tools/list' | 'tools/call') => {
      const make = method === 'tools/call'
      const response = await send(base + 'mcp', {
        method: 'POST',
        credentials: 'omit',
        redirect: 'error',
        referrerPolicy: 'no-referrer',
        cache: 'no-store',
        signal,
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json, text/event-stream',
          'MCP-Protocol-Version': version,
          'Mcp-Method': method,
          ...(make ? { 'Mcp-Name': 'create_example' } : {}),
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id,
          method,
          params: {
            _meta: metadata,
            ...(make
              ? {
                  name: 'create_example',
                  arguments: { example: 'dial', variables: [{ name: 'Shaft', formula: '36' }] },
                }
              : {}),
          },
        }),
      })
      if (response.status === 429) throw new ProbeError(busy)
      if (!response.ok || !response.body) throw new ProbeError(unavailable)
      const msg = JSON.parse(new TextDecoder().decode(await readLimited(response.body, 128 * 1024)))
      if (msg?.jsonrpc !== '2.0' || msg.id !== id || msg.result?.resultType !== 'complete' || msg.error)
        throw new ProbeError(make ? draftError : catalogError)
      return msg.result
    }
    const list = await call(1, 'tools/list')
    if (
      !Number.isSafeInteger(list.ttlMs) ||
      list.ttlMs < 0 ||
      !['public', 'private'].includes(list.cacheScope) ||
      !Array.isArray(list.tools) ||
      !expected.every((name) => list.tools.some((t: { name?: string }) => t?.name === name))
    )
      throw new ProbeError(catalogError)
    const reply = await call(2, 'tools/call')
    const url = reply.structuredContent?.reviewUrl
    if (reply.isError || typeof url !== 'string' || !url.startsWith(base + '#draft='))
      throw new ProbeError(draftError)
    // Decode locally. The link is data, never a navigation or follow-up fetch.
    const plan = await parseDraft(url).catch(() => undefined)
    if (!plan || !matchesDial(plan, 36)) throw new ProbeError(draftError)
    // A real dependency must survive a second local edit. Comparing formula
    // strings would miss a fixed hole or reject an equivalent expression.
    const edit = structuredClone(plan.recipe)
    const shaft = edit.variables?.find((v) => v.name === 'Shaft')
    if (!shaft) throw new ProbeError(draftError)
    shaft.formula = '40'
    try {
      if (!matchesDial(compileRecipe(edit), 40)) throw new ProbeError(draftError)
    } catch {
      throw new ProbeError(draftError)
    }
    return { model: plan.recipe }
  } catch (error) {
    return { error: error instanceof ProbeError ? error.message : unavailable }
  }
}
