import { chromium, firefox, webkit } from 'playwright-core'
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'
const engine = process.argv[2] || 'chrome'
const browser =
  engine === 'chrome'
    ? await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] })
    : await (engine === 'webkit' ? webkit : firefox).launch({ headless: true })
const page = await browser.newPage({ viewport: { width: 1320, height: 820 }, acceptDownloads: true })
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
page.setDefaultTimeout(45000)
const project = readFileSync('examples/files/01-Overlap.planetopart', 'utf8')
const bracket = readFileSync('examples/files/02-Angle-bracket.planetopart', 'utf8')
const load = async () => {
  await page.goto(pathToFileURL('standalone/index.html').href + '#editor')
  await page.locator('.arrow').waitFor()
}
const doc = () => page.evaluate(() => JSON.parse(localStorage.getItem('planetopart.designs.v1'))[0])
const drop = async (text, altKey = false, phase = 'drop') =>
  page.evaluate(
    ({ text, altKey, phase }) => {
      const data = new DataTransfer()
      data.items.add(new File([text], 'preview.planetopart'))
      const event = new DragEvent(phase, { bubbles: true, cancelable: true, altKey, dataTransfer: data })
      document.querySelector('canvas').dispatchEvent(event)
      return [event.defaultPrevented, document.body.dataset.drop || '']
    },
    { text, altKey, phase },
  )
const waitFor = async (title) => page.waitForFunction((title) => document.title.includes(title), title)
try {
  await load()
  assert.equal(await page.evaluate(() => typeof window.planeToPartDesktop), 'undefined')
  assert.match((await drop(project, false, 'dragenter'))[1], /Drop to open/)
  assert.match((await drop(project, true, 'dragover'))[1], /insert/)
  await page.screenshot({ path: '../' + engine + '-drop.png' })
  assert.deepEqual(await drop(project), [true, ''])
  await waitFor('Overlap study')
  const before = await doc()
  assert.equal(before.features.length, JSON.parse(project).features.length)
  await drop('not a project')
  await page.waitForTimeout(450)
  assert.deepEqual(await doc(), before)
  await drop(bracket, true)
  await page.waitForFunction(
    (n) => JSON.parse(localStorage.getItem('planetopart.designs.v1'))[0].features.length > n,
    before.features.length,
  )
  const added = await doc()
  assert.equal(added.id, before.id)
  assert.equal(added.features.length, before.features.length + JSON.parse(bracket).features.length)
  await page.keyboard.press('Control+z')
  await page.waitForFunction(
    (n) => JSON.parse(localStorage.getItem('planetopart.designs.v1'))[0].features.length === n,
    before.features.length,
  )
  await page.keyboard.press('/')
  await page.getByRole('dialog').first().waitFor()
  assert.match((await drop(bracket, false, 'dragover'))[1], /Finish or cancel/)
  await drop(bracket)
  await page.keyboard.press('Escape')
  assert.equal((await doc()).name, 'Overlap study')
  // A private test double simulates the local app menu. No filesystem or
  // native APIs are exposed to the page.
  await page.addInitScript(() => {
    Object.defineProperty(window, 'webkit', {
      value: {
        messageHandlers: {
          planeToPartReady: {
            postMessage(value) {
              window.hostReady = value
            },
          },
        },
      },
      configurable: true,
    })
  })
  await page.reload()
  await page.waitForFunction(() => window.hostReady === 'ready')
  const command = (id) => page.evaluate((id) => window.planeToPartDesktop.command(id), id)
  assert.equal(await command('unknown'), false)
  assert.equal(await command('new'), true)
  await waitFor('Untitled')
  const files = [{ name: 'reference.planetopart', data: Buffer.from(bracket).toString('base64') }]
  assert.ok(await page.evaluate((files) => window.planeToPartDesktop.receive(files, false), files))
  await waitFor('Angle bracket')
  const result = page.waitForEvent('download')
  assert.equal(await command('save'), true)
  const download = await result
  assert.match(download.suggestedFilename(), /Angle bracket\.planetopart$/)
  const copy = JSON.parse(readFileSync(await download.path(), 'utf8'))
  assert.equal(copy.name, 'Angle bracket')
  assert.equal(copy.features.length, JSON.parse(bracket).features.length)
  for (const id of ['fit', 'home', 'examples', 'search', 'export', 'library', 'help']) {
    assert.ok(await command(id), id)
    if (!['fit', 'home'].includes(id)) {
      await page.getByRole('dialog').first().waitFor()
      assert.equal(await command('new'), false)
      await page.keyboard.press('Escape')
      await page.getByRole('dialog').first().waitFor({ state: 'hidden' })
    }
  }
  assert.deepEqual(errors, [])
  console.log(
    engine,
    'file drops, modifier insert, undo, rejection, protected dialogs, host Open, export and menu checks passed',
  )
} catch (e) {
  console.error((await page.locator('body').innerText()).slice(-650), errors)
  throw e
} finally {
  await browser.close()
}
