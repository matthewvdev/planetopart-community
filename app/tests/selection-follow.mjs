import { chromium, webkit, firefox } from 'playwright-core'
import { pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'
const engine = process.argv[2] || 'chrome'
const browser =
  engine === 'chrome'
    ? await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] })
    : await (engine === 'webkit' ? webkit : firefox).launch({ headless: true })
const page = await browser.newPage({ viewport: { width: 1280, height: 840 }, hasTouch: true })
const m = page.mouse
const wait = (n = 350) => page.waitForTimeout(n)
const click = (name) => page.getByRole('button', { name, exact: true }).click()
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
page.setDefaultTimeout(5200)
const box = (id, name, extra = {}) => ({
  id,
  body: id,
  name,
  shape: 'rect',
  op: 'new',
  x: 0,
  y: 0,
  z: 0,
  w: 80,
  d: 50,
  h: 30,
  rotation: 0,
  radius: 0,
  finish: 'chamfer',
  rim: 'both',
  size: 0,
  color: '#b3c1d3',
  hidden: false,
  ...extra,
})
const load = async (name, features, op) => {
  await page.keyboard.press('Escape')
  await wait(100)
  await page.getByLabel('Project menu', { exact: true }).click()
  const result = page.waitForEvent('filechooser')
  await click('Open file')
  const combines = op ? [{ id: 'c', a: 'a', b: 'b', op, hidden: false }] : []
  const doc = {
    id: 'demo' + name.replace(/ /g, ''),
    name,
    features,
    combines,
    modified: Date.now(),
    selected: '',
  }
  await (
    await result
  ).setFiles({
    name: doc.id + '.planetopart',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(doc)),
  })
  await wait(650)
  assert.ok((await page.title()).startsWith(name))
}
const state = () => page.evaluate(() => JSON.parse(localStorage.getItem('planetopart.designs.v1'))[0])
const label = page.locator('.face-tools [role=status]')
const gizmo = page.locator('#gizmo .arrow')
const top = async () => {
  await page.locator('[data-face=top]').click()
  await wait()
}
const drag = async (x, y, dx, dy) => {
  await m.move(x, y)
  await m.down()
  await m.move(x + dx, y + dy, { steps: 8 })
  await m.up()
  await wait()
}
const inspect = async (name, locations) => {
  for (const p of locations) {
    await m.click(...p)
    await wait(95)
    if ((await label.isVisible()) && (await label.innerText()).includes(name)) return p
    await page.keyboard.press('Escape')
    await wait(90)
  }
  throw Error('Cannot find ' + name)
}
try {
  await page.goto(pathToFileURL('standalone/index.html').href + '#editor')
  await page.locator('.arrow').waitFor()
  await load('Face following', [box('a', 'Block')])
  await m.click(530, 320)
  await gizmo.waitFor()
  await page.keyboard.type('37')
  await page.keyboard.press('Enter')
  await wait()
  assert.equal((await state()).features[0].h, 37)
  assert.match(await label.innerText(), /4,000 mm²/)
  await page.getByRole('button', { name: 'Focus face' }).waitFor()
  await m.click(534, 293)
  await page.locator('.body-tools').waitFor()
  await load('Shell follow', [box('a', 'Case', { radius: 6, shell: { wall: 3, open: 'top' } })])
  const [x, y] = await inspect('Inside wall of Case', [
    [458, 310],
    [518, 298],
    [450, 273],
    [430, 314],
    [550, 338],
    [618, 342],
    [382, 330],
    [582, 310],
    [504, 275],
    [416, 290],
  ])
  const area = await label.innerText()
  await drag(x, y, 30, 15)
  assert.notEqual((await state()).features[0].shell.wall, 3)
  await page.getByRole('button', { name: 'Focus face' }).waitFor()
  assert.notEqual(area, await label.innerText())
  assert.match(await label.innerText(), /Inside wall of Case[\s\S]*mm²/)
  await m.click(x, y)
  await page.locator('.body-tools').waitFor()
  await page.keyboard.press('Escape')
  await wait()
  await m.click(x, y)
  await page.keyboard.press('Space')
  await wait()
  await page.locator('[data-face=front]').waitFor()
  assert.match(await label.innerText(), /Inside wall of Case/)
  await load('Cup arrow', [box('a', 'Cup', { w: 24, d: 24, radius: 2, shell: { wall: 2, open: 'top' } })])
  await inspect('Inside wall of Cup', [
    [517, 316],
    [515, 306],
    [507, 287],
    [495, 288],
    [488, 270],
    [551, 292],
    [512, 320],
    [489, 326],
    [530, 294],
    [572, 316],
  ])
  const arrow = await gizmo.boundingBox()
  await wait(470)
  await m.click(arrow.x + arrow.width / 2, arrow.y + arrow.height / 2)
  await wait()
  if (await label.isVisible()) assert.match(await label.innerText(), /Inside wall of Cup/)
  else await page.locator('.body-tools').waitFor()
  assert.equal((await state()).features[0].shell.wall, 2)
  await load(
    'Ceiling',
    [box('a', 'Block', { d: 60, h: 40 }), box('b', 'Cutout', { w: 44, d: 34, h: 25, z: -5 })],
    'cut',
  )
  await drag(184, 416, 0, -240)
  await page.locator('[data-face=bottom]').click()
  await wait()
  await m.click(530, 430)
  assert.match(await label.innerText(), /Ceiling of Cutout/)
  assert.equal(await gizmo.isVisible(), false)
  await drag(530, 430, 0, -60)
  assert.equal((await state()).features[1].h, 25)
  await load(
    'Flat union',
    [
      box('a', 'Left', { w: 60, d: 40, h: 20, x: -25 }),
      box('b', 'Right', { w: 60, d: 40, h: 20, x: 25, y: 8 }),
    ],
    'join',
  )
  await top()
  await m.click(401, 430)
  assert.match(await label.innerText(), /Joined face[\s\S]*4,480 mm²/)
  assert.equal(await gizmo.isVisible(), false)
  await wait(500)
  await m.click(650, 430)
  await page.locator('.body-tools').waitFor()
  assert.deepEqual(errors, [])
  console.log(
    engine,
    'Re-pick after typed resize and shell wall pull, narrow arrow, subtractive ceilings and planar unions passed.',
  )
} catch (e) {
  console.log((await page.locator('body').innerText()).slice(-650))
  await page.screenshot({ path: '../' + engine + '-face-follow-error.png' })
  throw e
} finally {
  await browser.close()
}
