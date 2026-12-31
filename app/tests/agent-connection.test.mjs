import test from 'node:test'
import assert from 'node:assert/strict'
import { checkConnection } from '../src/agent/connectionCheck.ts'
import { mcp } from '../../cloud/mcp.mjs'
import { parseDraft, draftHash } from '../src/agent/transfer.ts'
import { compileRecipe } from '../src/agent/recipe.ts'

const origin = 'http://127.0.0.1:5488/'
const serve = (url, opts) => mcp(new Request(url, opts))
const change = (modify) => async (url, opts) => {
  const response = await serve(url, opts)
  const data = await response.json()
  await modify(data.result, data)
  return Response.json(data)
}

test('Test server requests only the public sample and checks the two openings in the returned dial', async () => {
  const inputs = []
  const { model, error } = await checkConnection(origin, (url, options) => {
    inputs.push({ url, options })
    return serve(url, options)
  })
  assert.equal(error, undefined)
  const plan = compileRecipe(model)
  assert.equal(plan.bodies, 4)
  assert.equal(plan.values.get('shaft'), 36)
  assert.equal(plan.values.get('bore'), 36.5)
  assert.equal(inputs.length, 2)
  for (const { url, options } of inputs) {
    assert.equal(url, origin + 'mcp')
    assert.equal(options.credentials, 'omit')
    assert.equal(options.referrerPolicy, 'no-referrer')
    assert.equal(options.redirect, 'error')
    assert.equal(options.cache, 'no-store')
    const rpc = JSON.parse(options.body)
    assert.equal(options.headers['Mcp-Method'], rpc.method)
    assert.equal(options.headers['MCP-Protocol-Version'], '2026-07-28')
    const { _meta, ...params } = rpc.params
    assert.deepEqual(
      params,
      rpc.method === 'tools/list'
        ? {}
        : {
            name: 'create_example',
            arguments: {
              example: 'dial',
              variables: [{ name: 'Shaft', formula: '36' }],
            },
          },
    )
  }
})

test('missing cache hints, an incomplete catalog and a mismatched request ID never report success', async () => {
  for (const modify of [
    (r) => delete r.cacheScope,
    (r) => delete r.ttlMs,
    (r) => (r.ttlMs = -1),
    (r) => r.tools.pop(),
    (_, msg) => (msg.id = 99),
  ]) {
    let requests = 0
    const result = await checkConnection(
      origin,
      change((r, m) => {
        requests++
        modify(r, m)
      }),
    )
    assert.match(result.error, /incompatible/)
    assert.equal(result.model, undefined)
    assert.equal(requests, 1)
  }
})

test('reject a different origin, a fixed bore with the same numeric value and a failed tool', async () => {
  const alter = async (modify) =>
    checkConnection(
      origin,
      change(async (reply) => {
        if (reply.structuredContent) await modify(reply)
      }),
    )
  const fixed = await alter(async ({ structuredContent: data }) => {
    const plan = await parseDraft(data.reviewUrl)
    plan.recipe.variables.find((v) => v.name === 'Bore').formula = '36.5'
    data.reviewUrl = origin + (await draftHash(compileRecipe(plan.recipe)))
  })
  const fixedOpening = await alter(async ({ structuredContent: data }) => {
    const plan = await parseDraft(data.reviewUrl)
    plan.recipe.features.find((f) => f.id === 'socket').diameter = 36.5
    data.reviewUrl = origin + (await draftHash(compileRecipe(plan.recipe)))
  })
  const equivalent = await alter(async ({ structuredContent: data }) => {
    const plan = await parseDraft(data.reviewUrl)
    plan.recipe.variables.find((v) => v.name === 'Bore').formula = '2 * Gap + Shaft'
    data.reviewUrl = origin + (await draftHash(compileRecipe(plan.recipe)))
  })
  assert.ok(equivalent.model)
  const other = await alter(
    (r) =>
      (r.structuredContent.reviewUrl = r.structuredContent.reviewUrl.replace(
        origin,
        'https://example.invalid/',
      )),
  )
  const bad = await alter((r) => (r.isError = true))
  for (const result of [fixed, fixedOpening, other, bad]) {
    assert.match(result.error, /linked holes/)
    assert.equal(result.model, undefined)
  }
})

test('network loss, wrong response content and rate limiting show a local recovery path', async () => {
  for (const response of [
    () => {
      throw new Error('private text')
    },
    () => new Response('<html>empty</html>'),
    () => new Response('a'.repeat(150000)),
  ]) {
    const result = await checkConnection(origin, response)
    assert.match(result.error, /offline/)
    assert.ok(!result.error.includes('private text'))
  }
  const busy = await checkConnection(origin, () => new Response('', { status: 429 }))
  assert.match(busy.error, /minute/)
})
