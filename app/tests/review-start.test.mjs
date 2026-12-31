import assert from 'node:assert/strict'
import test from 'node:test'
import { reviewStarter } from '../src/agent/reviewStart.ts'

// A controlled stand-in for a compilation that finishes after the user
// skips several features or closes an entire project.
globalThis.window = { setTimeout, clearTimeout }
function fixture() {
  const workers = []
  const take = reviewStarter(
    () => {
      const worker = {
        messages: [],
        stopped: false,
        postMessage(task) {
          this.messages.push(task)
        },
        terminate() {
          this.stopped = true
        },
        ready() {
          this.onmessage({ data: { ready: true } })
        },
      }
      workers.push(worker)
      return worker
    },
    () => ({ solid: 'solid.wasm', cad: '' }),
  )
  return { take, workers }
}
test('rapid navigation discards superseded requests before sending any project', async () => {
  const { take, workers } = fixture()
  for (let i = 0; i < 40; i++) {
    const stop = new AbortController()
    const promise = take(stop.signal)
    stop.abort()
    await assert.rejects(promise, { name: 'AbortError' })
  }
  const current = take(new AbortController().signal)
  assert.equal(workers.length, 1)
  assert.equal(workers[0].stopped, false)
  assert.deepEqual(workers[0].messages, [{ init: true, solid: 'solid.wasm', cad: '' }])
  workers[0].ready()
  assert.equal(await current, workers[0])
  assert.equal(workers[0].onmessage, null)
  assert.equal(workers[0].onerror, null)
})
test('canceling the only request retires the unused worker once compilation finishes', async () => {
  const { take, workers } = fixture()
  const controller = new AbortController()
  const pending = take(controller.signal)
  controller.abort()
  await assert.rejects(pending, { name: 'AbortError' })
  await assert.rejects(take(controller.signal), { name: 'AbortError' })
  assert.equal(workers.length, 1)
  assert.ok(!workers[0].stopped)
  workers[0].ready()
  assert.ok(workers[0].stopped)
})
test('jobs have independent workers, in order, even if a queued request is canceled', async () => {
  const { take, workers } = fixture()
  const stop = new AbortController()
  const one = take(new AbortController().signal)
  const two = take(stop.signal)
  const three = take(new AbortController().signal)
  stop.abort()
  await assert.rejects(two, { name: 'AbortError' })
  workers[0].ready()
  assert.equal(workers.length, 2)
  assert.equal(await one, workers[0])
  workers[1].ready()
  assert.equal(await three, workers[1])
})
test('a broken module fails all outstanding requests cleanly and supports a fresh retry', async () => {
  const { take, workers } = fixture()
  const first = take(new AbortController().signal)
  const second = take(new AbortController().signal)
  workers[0].onmessage({ data: { error: 'not initialized' } })
  await assert.rejects(first, /Could not load/)
  await assert.rejects(second, /Could not load/)
  assert.ok(workers[0].stopped)
  const retry = take(new AbortController().signal)
  workers[1].ready()
  assert.equal(await retry, workers[1])
})
test('an unsupported worker constructor leaves no queued or idle task', async () => {
  const take = reviewStarter(
    () => {
      throw Error('blocked')
    },
    () => ({ solid: '', cad: '' }),
  )
  for (let i = 0; i < 2; i++) await assert.rejects(take(new AbortController().signal), /Could not load/)
})
