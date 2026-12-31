import { test, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { isNative, shareNative } from '../../app/src/nativeSave.ts'

afterEach(() => { delete globalThis.Capacitor })

test('downloads pass through in ordinary browsers', async () => {
  assert.equal(isNative(), false)
  assert.equal(await shareNative(new Blob(['browser']), 'model.stl'), false)
})

test('share plugin receives all STL bytes from the private cache, with a safe filename', async () => {
  const source = Buffer.alloc(1024 * 1024 + 5)
  for (let i = 0; i < source.length; i++) source[i] = i % 256
  const parts = []
  let path
  let shared
  globalThis.Capacitor = {
    isNativePlatform: () => true,
    Plugins: {
      Filesystem: {
        async writeFile(options) {
          path = options.path
          assert.match(path, /^planetopart\/\d+\/[^/]+\.stl$/)
          assert.equal(options.directory, 'CACHE')
          assert.equal(options.recursive, true)
          parts.push(Buffer.from(options.data, 'base64'))
          return { uri: 'file:///cache/' + path }
        },
        async appendFile(options) {
          assert.equal(options.path, path)
          assert.equal(options.directory, 'CACHE')
          parts.push(Buffer.from(options.data, 'base64'))
        }
      },
      Share: { async share(options) { shared = options.files } }
    }
  }
  assert.equal(await shareNative(new Blob([source]), '../Test / défi.stl'), true)
  assert.ok(parts.length > 1)
  assert.deepEqual(Buffer.concat(parts), source)
  assert.deepEqual(shared, ['file:///cache/' + path])
})

test('missing native plugins do not silently lose a download', async () => {
  globalThis.Capacitor = { isNativePlatform: () => true }
  await assert.rejects(shareNative(new Blob(['data']), 'project.json'), /unavailable/)
})
