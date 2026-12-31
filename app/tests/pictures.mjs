import { chromium, firefox, webkit } from 'playwright-core'
import { pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'
import { deflateSync } from 'node:zlib'
import { buildSolids, initKernel } from '../src/kernel.ts'
import { expand, readDrawing } from '../src/model.ts'
await initKernel()
const engine = process.argv[2] || 'chrome'
const browser =
  engine === 'chrome'
    ? await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] })
    : await (engine === 'webkit' ? webkit : firefox).launch()
const page = await browser.newPage({ viewport: { width: 1300, height: 840 }, hasTouch: true })
const errors = [],
  network = []
page.on('pageerror', (e) => errors.push(e.message))
page.on('request', (r) => {
  if (/^https?:/.test(r.url())) network.push(r.url())
})
page.setDefaultTimeout(33000)
const button = (name) => page.getByRole('button', { name, exact: true })
const field = (name) => page.getByLabel(name, { exact: true })
const click = (name) => button(name).click()
const state = () =>
  page.evaluate(() => {
    const key = Object.keys(localStorage).find((k) => k.endsWith('.designs.v1'))
    return JSON.parse(localStorage.getItem(key))[0]
  })
const preview = page.getByRole('img', { name: 'Drawing preview' })
const dialog = page.locator('.dialog.artwork')
const snap = async (name) => {
  await page.waitForTimeout(400)
  await page.screenshot({ path: '../' + engine + '-picture-' + name + '.png' })
}
const near = (a, b, tol, why = '') => assert.ok(Math.abs(a - b) <= tol, why + ' ' + a + ' should be ' + b)
const volumes = (doc) => buildSolids(expand(readDrawing(doc).features)).map((m) => m.volume)
/** A badge of 400 × 200 pixels as a browser draws it: a plate with a round hole, and a triangle beside it. */
const badge = async (type, clear = false) => {
  const text = await page.evaluate(
    async ([kind, see]) => {
      const c = document.createElement('canvas')
      ;[c.width, c.height] = [400, 200]
      const g = c.getContext('2d')
      if (!see) {
        g.fillStyle = '#fff'
        g.fillRect(0, 0, 400, 200)
      }
      g.fillStyle = '#1962f0'
      g.beginPath()
      g.roundRect(20, 20, 200, 160, 30)
      g.moveTo(160, 100)
      g.arc(120, 100, 40, 0, 2 * Math.PI)
      g.fill('evenodd')
      g.fillStyle = '#eb7121'
      g.beginPath()
      g.moveTo(260, 180)
      g.lineTo(380, 180)
      g.lineTo(320, 40)
      g.fill()
      return c.toDataURL(kind, 0.9)
    },
    [type, clear],
  )
  assert.ok(text.startsWith('data:' + type), type)
  return Buffer.from(text.split(',')[1], 'base64')
}
// Its colors in square pixels, by drawing it.
const PLATE = 200 * 160 - (4 - Math.PI) * 900 - Math.PI * 1600,
  TRIANGLE = (120 * 140) / 2
const open = async (name, buffer, insert = false) => {
  await click('Project menu')
  const chosen = page.waitForEvent('filechooser')
  await click(insert ? 'Insert into design' : 'Open file')
  const picker = await chosen
  assert.match(await picker.element().getAttribute('accept'), /\.png,\.jpg/)
  await picker.setFiles({ name, mimeType: 'application/octet-stream', buffer })
}
const applied = async (label) => {
  await click(label)
  await preview.waitFor({ state: 'hidden' })
  await page.waitForTimeout(380)
}
/** A white PNG, however large it says it is. */
const flat = (width, height) => {
  const table = Array.from({ length: 256 }, (_, n) => {
    for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1
    return n >>> 0
  })
  const part = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]),
      out = Buffer.alloc(body.length + 8)
    let c = 0xffffffff
    for (const b of body) c = table[(c ^ b) & 255] ^ (c >>> 8)
    out.writeUInt32BE(data.length)
    body.copy(out, 4)
    out.writeUInt32BE((c ^ 0xffffffff) >>> 0, body.length + 4)
    return out
  }
  const head = Buffer.alloc(13)
  head.writeUInt32BE(width)
  head.writeUInt32BE(height, 4)
  head.set([1, 0, 0, 0, 0], 8)
  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    part('IHDR', head),
    // White, and at most the first million bytes of it.
    part(
      'IDAT',
      deflateSync(
        Buffer.from(
          Uint8Array.from({ length: Math.min(1e6, (Math.ceil(width / 8) + 1) * height) }, (_, i) =>
            i % (Math.ceil(width / 8) + 1) ? 255 : 0,
          ),
        ),
      ),
    ),
    part('IEND', Buffer.alloc(0)),
  ])
}
try {
  await page.goto(pathToFileURL('standalone/index.html').href + '#editor')
  await page.locator('.arrow').waitFor()
  const old = await state()

  // A clean logo: exact curves, its white paper left out, and a size to set.
  const png = await badge('image/png')
  await open('Badge.PNG', png)
  await preview.waitFor()
  assert.match(await page.locator('.dialog .section-h').innerText(), /Import picture/)
  let words = await dialog.innerText()
  assert.match(words, /Estimated trace deviation is <?0\.\d+ mm/)
  assert.match(words, /no physical size/)
  assert.match(words, /white page background was left out/i)
  // Four lines and four arcs, the circle, and three lines.
  assert.match(words, /12 curves/)
  assert.equal(await field('Picture width').inputValue(), '100')
  await snap('preview')
  await click('Cancel')
  assert.deepEqual(await state(), old, 'cancel changes nothing')

  // 360 pixels from the plate to the end of the triangle become 90 mm.
  await open('Badge.png', png)
  await preview.waitFor()
  await field('Picture width').fill('90')
  await click('Extrude fills')
  await field('Picture thickness').fill('3')
  await applied('Import solids')
  let doc = await state()
  assert.deepEqual(
    doc.features.map((f) => f.op + ' ' + f.color),
    ['new #1962f0', 'cut #1962f0', 'new #eb7121'],
  )
  assert.equal(doc.paths.length, 1)
  assert.equal(doc.name, 'Badge')
  let [plate, triangle] = volumes(doc)
  near(plate, (3 * PLATE) / 16, 6, 'plate')
  near(triangle, (3 * TRIANGLE) / 16, 3, 'triangle')
  await snap('solids')

  // The same as JPG and WebP, as a photo that was taken with the camera on its side, and with nothing around it.
  const jpg = await badge('image/jpeg'),
    // Quarter turn, as a camera writes it down.
    note = Buffer.from(
      'ffe1002245786966000049492a00080000000100120103000100000006000000' + '00000000',
      'hex',
    ),
    turned = Buffer.concat([jpg.subarray(0, 2), note, jpg.subarray(2)]),
    kinds = [
      ['Badge.jpg', jpg, 1],
      ['Turned.jpeg', turned, 2],
      ['Clear.png', await badge('image/png', true), 1],
    ]
  if (engine !== 'webkit') kinds.push(['Badge.webp', await badge('image/webp'), 1])
  for (const [name, buffer, way] of kinds) {
    await open(name, buffer)
    await preview.waitFor()
    words = await dialog.innerText()
    assert.equal(/background was left out/i.test(words), name !== 'Clear.png', name)
    await field(way === 1 ? 'Picture width' : 'Picture height').fill('90')
    near(Number(await field(way === 1 ? 'Picture height' : 'Picture width').inputValue()), 40, 0.1, name)
    await click('Extrude fills')
    await applied('Import solids')
    doc = await state()
    assert.equal(doc.features.length, 3, name)
    ;[plate, triangle] = volumes(doc)
    near(plate, (3 * PLATE) / 16, 25, name + ' plate')
    near(triangle, (3 * TRIANGLE) / 16, 12, name + ' triangle')
  }

  // Fewer colors on request.
  await open('Badge.png', png)
  await preview.waitFor()
  await field('Colors to tell apart').selectOption('2')
  await page.getByText(/more colors than were used/).waitFor()
  await click('Extrude fills')
  assert.equal(await page.locator('.art-palette button').count(), 1)
  await field('Colors to tell apart').selectOption('0')
  await page.waitForFunction(() => document.querySelectorAll('.art-palette button').length === 2)
  await click('Cancel')

  // Into a design, on a phone.
  await page.setViewportSize({ width: 390, height: 844 })
  await open('Badge.png', png, true)
  await preview.waitFor()
  await field('Picture width').fill('45')
  await snap('phone')
  const wide = await dialog.evaluate((el) => [el.scrollWidth, el.clientWidth])
  assert.ok(wide[0] <= wide[1] + 1, JSON.stringify(wide))
  await applied('Insert sketch')
  doc = await state()
  assert.equal(doc.paths.length, 2)
  near(Object.keys(doc.paths[1].sketch.curves).length, 12, 0, 'curves')

  // What cannot be used is refused in words, and the design stays.
  const before = await state()
  for (const [name, buffer, why] of [
    ['Empty.png', flat(60, 40), /only one color/],
    // Eighty thousand by eighty thousand pixels in a kilobyte.
    ['Bomb.png', flat(80000, 80000), /50 megapixels/],
    [
      'Broken.jpg',
      Buffer.concat([jpg.subarray(0, 700), Buffer.alloc(40)]),
      /cannot be read|only one color|too small/,
    ],
    ['Not a picture.png', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'), /Choose a PNG/],
  ]) {
    await open(name, buffer)
    await page.getByText(why).first().waitFor()
    await page.waitForTimeout(200)
    assert.deepEqual(await state(), before, name)
  }
  assert.deepEqual(network, [])
  assert.deepEqual(errors, [])
  console.log(
    engine,
    'clean logo, JPG, WebP, camera on its side, see-through background, fewer colors, solids with their volumes, a phone, refused files passed',
  )
} catch (e) {
  await snap('error')
  console.error(errors, network)
  console.error((await page.locator('.dialog,.feedback,.toast').allInnerTexts()).map((s) => s.slice(0, 500)))
  throw e
} finally {
  await browser.close()
}
