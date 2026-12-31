import test from 'node:test'
import { readFileSync, readdirSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import { relink } from '../scripts/relink.mjs'

const text = (path) => readFileSync(path, 'utf8')
const bytes = (path) => readFileSync(path)
const sha = (data) => createHash('sha256').update(data).digest('hex')
const engine = 'node_modules/replicad-opencascadejs/dist'

test('editor and distribution notices agree with the locks and bundled sketch fonts', () => {
  const software = text('src/thirdParty.txt')
  const fonts = text('src/fonts/LICENSES.txt')
  const all = text('../THIRD-PARTY.txt')
  assert.equal(all, software + '\n\n' + fonts)
  for (const lock of ['package-lock.json', '../native/package-lock.json']) {
    for (const [dir, info] of Object.entries(JSON.parse(text(lock)).packages)) {
      if (!dir || info.dev) continue
      const name = dir.split('node_modules/').at(-1) + ' ' + info.version
      assert.ok(all.includes(name), 'Review the notice for ' + name)
    }
  }
  for (const f of readdirSync('src/fonts').filter((f) => f.endsWith('.woff'))) assert.ok(fonts.includes(f), f)
  for (const key of [
    'Open CASCADE Technology',
    'Open CASCADE exception',
    'GNU LESSER GENERAL PUBLIC LICENSE',
    'src/patches',
  ])
    assert.ok(software.includes(key), key)
  for (const source of JSON.parse(text('scripts/geometry-sources.json'))) {
    assert.match(source.revision, /^[0-9a-f]{40}$/)
    assert.match(source.sha256, /^[0-9a-f]{64}$/)
  }
  assert.equal(
    sha(bytes(engine + '/replicad_single.wasm')),
    'a9335919fa64bfeaee3e241d3139ad134022682429c6688e20d8ca12093d33d9',
    'Review sources and notices when the CAD engine changes.',
  )
})

test('the offline linker supplies exactly one engine to the main thread and worker', () => {
  const main = '__PTP_MAIN_FACTORY__'
  const worker = '__PTP_WORKER_FACTORY__'
  const wasm = '__PTP_ENGINE_BYTES__'
  const result = relink(main + '\n' + worker + '\n' + wasm, engine)
  assert.ok(!result.includes(main) && !result.includes(worker) && !result.includes(wasm))
  assert.ok(!result.includes('import.meta.url') && !result.includes('export default Module'))
  const encoded = result.slice(result.lastIndexOf('\n') + 1)
  assert.equal(sha(Buffer.from(encoded, 'base64')), sha(bytes(engine + '/replicad_single.wasm')))
  assert.throws(() => relink(main + main + worker + wasm, engine), /exactly one/)
})

test('upgrades refuse missing or unsafe library identifiers', () => {
  function run(id, upgrade = true) {
    const env = { ...process.env }
    delete env.PTP_LIBRARY_ID
    if (id !== undefined) env.PTP_LIBRARY_ID = id
    return spawnSync(process.execPath, ['scripts/library.mjs', ...(upgrade ? ['--upgrade'] : [])], { env })
  }
  assert.equal(run(undefined, false).status, 0)
  assert.notEqual(run(undefined).status, 0)
  assert.notEqual(run('').status, 0)
  assert.notEqual(run('bad/name').status, 0)
  assert.notEqual(run("example'").status, 0)
  assert.equal(run('workshop_1').status, 0)
})
