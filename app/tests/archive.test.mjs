import assert from 'node:assert/strict'
import { test } from 'node:test'
import { indexedDB, IDBObjectStore, IDBTransaction } from 'fake-indexeddb'
import { archive, forget, getArchive, recover } from '../src/archive.ts'
import { sample } from '../src/model.ts'

test('a denied connection rejects and can be retried', async () => {
  Object.defineProperty(globalThis, 'indexedDB', {
    configurable: true,
    get() {
      throw new DOMException('Storage disabled', 'SecurityError')
    },
  })
  await assert.rejects(getArchive(), { name: 'SecurityError' })
  Object.defineProperty(globalThis, 'indexedDB', { configurable: true, value: indexedDB })
  assert.deepEqual(await getArchive(), [])
})

test('saves are ordered, history ignores timestamps, renaming and selection', async () => {
  const first = { ...sample(), modified: 10 }
  const blank = { ...first, features: [], selected: '', modified: 1 }
  const update = { ...first, features: first.features.map((f) => ({ ...f, h: f.h + 4 })), modified: 30 }
  const other = { ...sample(), modified: 20 }
  await Promise.all([archive(blank), archive(first), archive(other)])
  assert.equal(await recover(first.id), undefined)
  await archive(update)
  await archive({ ...update, selected: '', name: 'Renamed', modified: 31 })
  assert.deepEqual(await recover(first.id), first)
  assert.deepEqual(
    (await getArchive()).map((d) => d.id),
    [first.id, other.id],
  )
  await archive({ ...blank, modified: 40 })
  await archive({ ...blank, modified: 41, name: 'Empty' })
  const backup = await recover(first.id)
  assert.equal(backup.name, 'Renamed')
  assert.deepEqual(backup.features, update.features)
  backup.features[0].h = 100
  assert.deepEqual((await recover(first.id)).features, update.features)
  await forget(first.id)
  assert.equal(await recover(first.id), undefined)
  assert.deepEqual(await getArchive(), [other])
  await forget(other.id)
})

test('STEP source, mesh and combine-only changes survive a reload and deletion', async () => {
  const doc = sample()
  doc.features[0].sourceSTEP = 'ISO-10303-21;\n'.repeat(450000)
  doc.features[0].mesh = {
    positions: Array.from({ length: 90000 }, (_, i) => i / 73),
    center: [1, 2, 3],
    size: [10, 11, 12],
  }
  const updated = { ...doc, combines: [{ id: 'co', a: 'a', b: 'b', op: 'cut', hidden: false }] }
  await archive(doc)
  await archive(updated)
  const fresh = await import('../src/archive.ts?reopen')
  assert.deepEqual(await fresh.recover(doc.id), doc)
  assert.deepEqual(await fresh.getArchive(), [updated])
  await Promise.all([archive(updated), forget(doc.id)])
  assert.deepEqual(await getArchive(), [])
  assert.equal(await recover(doc.id), undefined)
})

test('a synchronous clone error and a late abort preserve both committed versions', async () => {
  const doc = sample()
  const empty = { ...doc, features: [] }
  await archive(doc)
  await archive(empty)
  await assert.rejects(archive({ ...doc, selected: () => {} }), { name: 'DataCloneError' })
  const original = IDBObjectStore.prototype.put
  IDBObjectStore.prototype.put = function (...args) {
    const req = original.apply(this, args)
    req.onsuccess = () => this.transaction.abort()
    return req
  }
  try {
    await assert.rejects(archive(doc))
  } finally {
    IDBObjectStore.prototype.put = original
  }
  assert.deepEqual(await getArchive(), [empty])
  assert.deepEqual(await recover(doc.id), doc)
  await forget(doc.id)
})

test('a quota failure writing the recovery store aborts the matching replacement', async () => {
  const doc = sample()
  await archive(doc)
  const original = IDBObjectStore.prototype.put
  IDBObjectStore.prototype.put = function (...args) {
    if (this.name === 'recovery') throw new DOMException('Full', 'QuotaExceededError')
    return original.apply(this, args)
  }
  try {
    await assert.rejects(archive({ ...doc, features: [] }), { name: 'QuotaExceededError' })
  } finally {
    IDBObjectStore.prototype.put = original
  }
  assert.deepEqual(await getArchive(), [doc])
  assert.equal(await recover(doc.id), undefined)
  await forget(doc.id)
})

test('The project archive deduplicates shared geometry on disk and expands it for recovery', async () => {
  const model = sample()
  const mesh = { positions: [1, 2, 3, 4, 5, 6, 7, 8, 9], center: [3, 4, 5], size: [6, 6, 6] }
  const sourceSTEP = 'data:application/step;base64,' + 'YWJi'.repeat(50)
  const doc = {
    ...model,
    features: ['a', 'b'].map((id, i) => ({
      ...model.features[0],
      id,
      body: id,
      mesh,
      sourceSTEP,
      sourcePart: i,
    })),
  }
  await archive(doc)
  const prior = await getArchive()
  assert.deepEqual(prior.find((d) => d.id === doc.id).features, doc.features)
  const moved = { ...doc, features: doc.features.map((f) => ({ ...f, x: 25 })) }
  await archive(moved)
  assert.deepEqual(await recover(doc.id), doc)
  const withPlane = {
    ...moved,
    planes: [{ id: 'p', name: 'Offset', plane: 'xy', level: 5, anchor: [0, 0, 5] }],
  }
  await archive(withPlane)
  assert.deepEqual(await recover(doc.id), moved)
  await forget(doc.id)
})
