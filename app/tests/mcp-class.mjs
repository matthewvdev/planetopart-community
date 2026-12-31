// Rehearse a lab in a local Worker. Many school computers can share one address.
import assert from 'node:assert/strict'
const endpoint = new URL('/mcp', process.argv[2] || 'http://127.0.0.1:8787/')
if (endpoint.protocol !== 'http:' || endpoint.hostname !== '127.0.0.1')
  throw Error('This rehearsal uses a local Worker only.')
let count = 0
async function send(method, params = {}, notify = false) {
  const id = ++count
  const response = await fetch(endpoint, {
    method: 'POST',
    redirect: 'error',
    headers: { Accept: 'application/json, text/event-stream', 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', ...(notify ? {} : { id }), method, params }),
  })
  if (notify) return assert.equal(response.status, 202)
  const body = await response.json()
  assert.equal(response.status, 200, body.error?.message)
  assert.equal(body.id, id)
  assert.equal(body.error, undefined)
  const result = body.result
  assert.ok(!result?.isError, result.content?.[0]?.text)
  return result
}
const call = async (name, args) => (await send('tools/call', { name, arguments: args })).structuredContent
const start = performance.now()
const students = Array.from({ length: 36 }, (_, i) => i)
const urls = await Promise.all(
  students.map(async (i) => {
    const { protocolVersion } = await send('initialize', {
      protocolVersion: '2025-11-25',
      clientInfo: { name: 'workbench', version: '1' },
      capabilities: {},
    })
    assert.equal(protocolVersion, '2025-11-25')
    await send('notifications/initialized', {}, true)
    assert.equal((await send('tools/list')).tools.length, 5)
    const { reviewUrl } = await call('create_example', { example: 'dial' })
    const n = 30 + i / 4
    const edit = await call('revise_model', {
      draft: reviewUrl,
      variables: [{ name: 'Shaft', formula: n + ' mm' }],
    })
    const data = await call('inspect_model', { draft: edit.reviewUrl })
    assert.equal(data.variables.find((v) => v.name === 'Bore').value, n + 0.5)
    assert.equal(data.bodies, 4)
    assert.equal(edit.revision.affectedBodyIds.length, i === 0 ? 0 : 3)
    return edit.reviewUrl
  }),
)
assert.equal(new Set(urls).size, students.length)
console.log(
  students.length +
    ' learners shared one loopback IP. ' +
    count +
    ' calls, distinct drafts, correct dependent bores. ' +
    Math.round(performance.now() - start) +
    ' ms.',
)
