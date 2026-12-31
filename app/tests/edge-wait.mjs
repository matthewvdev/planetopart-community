import { chromium, webkit, firefox } from 'playwright-core'
import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'
const engine = process.argv[2] || 'chrome'
const browser =
  engine === 'chrome'
    ? await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] })
    : await (engine === 'webkit' ? webkit : firefox).launch({ headless: true })
const p = await browser.newPage({ viewport: { width: 1280, height: 840 }, hasTouch: true })
p.setDefaultTimeout(90000)
const errors = []
p.on('pageerror', (error) => errors.push(error.message))
const click = (name) => p.getByRole('button', { name, exact: true }).click()
const wait = () => p.waitForTimeout(450)
const amount = async (name, value) => {
  const f = p.getByLabel(name, { exact: true })
  await f.fill(String(value))
  await f.press('Enter')
  await wait()
}
const current = () =>
  p.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const db = indexedDB.open('planetopart.archive')
        db.onerror = () => reject(db.error)
        db.onsuccess = () => {
          const read = db.result
            .transaction('projects', 'readonly')
            .objectStore('projects')
            .get(localStorage.getItem('planetopart.designs.v1.active'))
          read.onsuccess = () => {
            db.result.close()
            resolve(
              read.result.features.map((f) => ({
                id: f.id,
                hidden: f.hidden,
                h: f.h,
                mesh: !!f.mesh,
                edgeFinish: f.edgeFinish,
              })),
            )
          }
          read.onerror = () => reject(read.error)
        }
      }),
  )
const doc = async () => ({ features: await current() })
try {
  // Only the test owns the gate. The worker still computes the real
  // geometry after the user has cancelled a queued or in-flight command.
  await p.addInitScript(() => {
    window.holdType = 'open'
    window.Worker = class extends Worker {
      postMessage(...args) {
        if (args[0].type === window.holdType) {
          window.holdType = ''
          window.resumeGeometry = () => {
            window.resumeGeometry = null
            super.postMessage(...args)
          }
          return
        }
        return super.postMessage(...args)
      }
    }
  })
  await p.goto(pathToFileURL('standalone/index.html').href + '#editor')
  await p.locator('.arrow').waitFor()
  await click('New design')
  await wait()
  await p.touchscreen.tap(320, 270)
  await p.touchscreen.tap(720, 600)
  await wait()
  await amount('Tool amount', 30)
  await click('Select')
  await wait()
  await wait()
  const initial = await doc()
  await p.mouse.click(440, 397)
  const cancel = p.getByRole('button', { name: 'Cancel edge operation' })
  await amount('Edge size', 2)
  await p.locator('.edge-tools[data-pending=true]').waitFor()
  await p.waitForFunction(() => !!window.resumeGeometry)
  await cancel.waitFor()
  await p.screenshot({ path: '../' + engine + '-wait-open.png' })
  await cancel.tap()
  await p.locator('.edge-tools').waitFor({ state: 'hidden' })
  await p.evaluate(() => window.resumeGeometry())
  await wait()
  assert.deepEqual((await doc()).features, initial.features)
  await p.mouse.click(440, 397)
  await p.locator('.edge-tools[data-ready=true]').waitFor()
  await p.evaluate(() => (window.holdType = 'finish'))
  await amount('Edge size', 2.5)
  await p.waitForFunction(() => !!window.resumeGeometry)
  await cancel.waitFor()
  await p.setViewportSize({ width: 320, height: 568 })
  await wait()
  const b = await cancel.boundingBox()
  assert.ok(b.width >= 44 && b.height >= 44 && b.x >= 0 && b.x + b.width <= 320)
  await p.screenshot({ path: '../' + engine + '-wait-mobile.png' })
  await cancel.tap()
  await p.evaluate(() => window.resumeGeometry())
  await wait()
  await wait()
  assert.deepEqual((await doc()).features, initial.features)
  await amount('Edge size', 1.5)
  await p.locator('.edge-tools[data-applied=true][data-pending=false]').waitFor()
  await wait()
  assert.equal((await doc()).features.at(-1).edgeFinish.size, 1.5)
  await click('Done editing edge')
  await click('Undo')
  await wait()
  assert.deepEqual((await doc()).features, initial.features)
  assert.deepEqual(errors, [])
  console.log(
    engine,
    'Cold edge preparation, pending finish on phone, aborts, late responses, retry and undo passed',
  )
} catch (e) {
  console.error((await p.locator('body').innerText()).slice(-640), errors)
  throw e
} finally {
  await browser.close()
}
