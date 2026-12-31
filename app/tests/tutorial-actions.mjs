// Check the guided controls after each step; dispatch real pointer/touch actions.
import { chromium, webkit, firefox } from 'playwright-core'
import { pathToFileURL } from 'node:url'
import { mkdir } from 'node:fs/promises'
import assert from 'node:assert/strict'
const engine = process.argv[2] || 'chrome'
const url = process.argv.find((a) => a.startsWith('http')) || pathToFileURL('standalone/index.html').href
const mobile = process.argv.includes('--phone')
const reducedMotion = process.argv.includes('--reduce') ? 'reduce' : 'no-preference'
const width = mobile ? 390 : 1380,
  height = mobile ? 844 : 890
const browser =
  engine === 'chrome'
    ? await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] })
    : await (engine === 'webkit' ? webkit : firefox).launch()
const dir = process.env.PTP_GUIDE_DIR || '../test-guidance'
await mkdir(dir, { recursive: true })
const errors = []
let page,
  step = 0
const wait = (ms = 390) => page.waitForTimeout(ms)
const btn = (n) => page.getByRole('button', { name: n, exact: true })
const field = (n) => page.getByLabel(n, { exact: true })
const snap = (n) => page.screenshot({ path: dir + '/' + engine + '-' + width + '-' + n + '.png' })
const tap = async (p) => {
  if (mobile) await page.touchscreen.tap(p.x, p.y)
  else await page.mouse.click(p.x, p.y)
}
const enter = async (n, v) => {
  const el = field(n)
  await el.fill(String(v))
  await el.press('Enter')
  await wait()
}
const open = async (task) => {
  if (page) await page.close()
  page = await browser.newPage({ viewport: { width, height }, hasTouch: mobile, reducedMotion })
  page.setDefaultTimeout(10000)
  // Keep a local Vite reload from interrupting a half-finished sketch.
  if (url.startsWith('http')) await page.routeWebSocket('**/*', () => {})
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(url + '?tutorial=' + task, { timeout: 59000 })
  await page.locator('.coach[data-task=' + task + ']').waitFor({ timeout: 45000 })
  await wait(710)
}
async function cue(expect, hit = false, photo = '') {
  await wait()
  const el = page.locator('.lesson-anchor:visible')
  await el.waitFor({ timeout: 5200 })
  const info = await el.evaluate((a) => {
    const box = a.getBoundingClientRect(),
      x = box.x + box.width / 2,
      y = box.y + box.height / 2
    const hit = document.elementFromPoint(x, y)
    const btn = hit?.closest('button')
    return {
      x,
      y,
      key: a.dataset.aim,
      task: document.querySelector('.coach')?.dataset.task,
      control:
        btn?.getAttribute('aria-label') ||
        btn?.textContent?.trim() ||
        hit?.getAttribute('aria-label') ||
        hit?.tagName,
      clean: !!hit && !hit.closest('.lesson-pointer'),
    }
  })
  console.log(++step, info.task, info.key, info.control?.slice(0, 40))
  assert.ok(info.clean)
  if (expect) assert.match(info.key, expect, JSON.stringify(info))
  if (photo) await snap(photo)
  if (hit) {
    await tap(info)
    await wait(200)
  }
  return info
}
const advance = async () => {
  await page.locator('.coach[data-checked=true]').waitFor()
  if (await page.locator('.lesson-anchor[data-aim*="Close sidebar"]:visible').count())
    await click(/Close sidebar/)
  await cue(/coach-go/, true)
  await wait(450)
}
const update = async (name, value) => {
  await cue(new RegExp(name))
  return enter(name, value)
}
const click = async (pattern) => cue(pattern, true)
const onFace = async (name) => {
  await click(/data-target="1"/)
  await click(new RegExp(name + ' on face'))
}
const properties = async () => {
  if (mobile) await click(/Items and properties/)
}
const draw = async () => {
  await wait(360)
  const one = await cue(/data-target="1"/)
  const box = await page.locator('[data-target="2"]>circle').first().boundingBox()
  await page.mouse.move(one.x, one.y)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 6 })
  await page.mouse.up()
  await wait(610)
}
const choose = async (name, val) => {
  await cue(new RegExp(name))
  await field(name).selectOption(val)
  await wait()
}
const checks = {
  async edge() {
    await cue(/data-target="1"/, true, 'edge-pick')
    await page.getByLabel('Select multiple edges').waitFor()
    await cue(/Drag edge finish/, false, 'edge-blue')
    const text = await page.locator('.coach-copy').innerText()
    assert.ok(mobile ? text.includes('+') : text.includes('Shift-click'), text)
    await btn('Select multiple edges').click()
    await page.locator('.edge-group-menu button').first().waitFor({ timeout: 24000 })
    await cue(/Top loop/, true, 'edge-loop')
    await cue(/Drag edge finish/, false, 'edge-many')
    await btn('Chamfer edge').click()
    await enter('Edge size', 2)
    await page.getByRole('button', { name: 'Done editing edge', exact: true }).waitFor()
    await page.waitForFunction(() =>
      document.querySelector('.lesson-anchor')?.dataset.aim?.includes('Done editing edge'),
    )
    await click(/Done editing edge/)
    await page.locator('.coach[data-checked=true]').waitFor()
    await cue(/coach-go/, false, 'edge-complete')
  },
  async dial() {
    await onFace('Circle')
    await draw()
    await choose('Extrusion type', 'new')
    await update('Handle dimension', 10)
    await advance()
    await cue(/Fillet/, true)
    const waiting = await page.locator('.coach[data-task=round][data-checked=false]').count()
    if (waiting) await update('Handle dimension', 2)
    await advance()
    await properties()
    await click(/Shell/)
    if ((await field('Shell opening').inputValue()) !== 'bottom') await choose('Shell opening', 'bottom')
    if (Number(await field('Wall thickness').inputValue()) !== 6) await update('Wall thickness', 6)
    await advance()
    await onFace('Hole')
    await click(/Counterbore/)
    if (
      (await btn('Through').count()) &&
      (await btn('Through').first().getAttribute('aria-pressed')) === 'false'
    )
      await click(/Through/)
    for (const [name, val] of [
      ['Hole diameter', 5],
      ['Head diameter', 10],
      ['Recess depth', 3],
    ]) {
      if (Number(await field(name).inputValue()) !== val) await update(name, val)
    }
    await click(/At face center/)
    await click(/Face center/)
    await update('Hole offset X', 45)
    await update('Hole offset Y', 25)
    await cue(/Mirror to four corners/, true, 'mirror')
    assert.equal(await page.locator('[data-hole]').count(), 4)
    await click(/Preview/)
    await click(/Cut 4 holes/)
    await advance()
    await onFace('Hole')
    await click(/Bolt circle/)
    await update('Hole diameter', 2.5)
    await update('Pitch diameter', 22)
    await update('Hole count', 10)
    await click(/Blind/)
    await update('Hole depth', 1.5)
    await click(/Cut 10 holes/)
    await advance()
  },
  async route() {
    await click(/Path/)
    if ((await field('Path plane').inputValue()) !== 'xy') await choose('Path plane', 'xy')
    await update('Path plane offset', 14)
    await wait(740)
    const targets = await page.locator('[data-target]>circle:first-of-type').evaluateAll((nodes) => {
      const area = document.querySelector('.viewport canvas').getBoundingClientRect()
      return nodes.map((n) => {
        const r = n.getBoundingClientRect()
        const x = r.x + r.width / 2,
          y = r.y + r.height / 2
        return [
          Math.min(r.top - area.top, area.bottom - r.bottom, r.left - area.left, area.right - r.right),
          document.elementFromPoint(x, y)?.tagName,
        ]
      })
    })
    console.log('Route targets', JSON.stringify(targets))
    await snap('route-all')
    assert.equal(targets.length, 4)
    assert.ok(targets.every(([clearance, tag]) => clearance > 3 && tag === 'CANVAS'))
    await click(/data-target="1"/)
    await click(/data-target="2"/)
    await click(/Tangent/)
    await click(/data-target="3"/)
    await click(/Line/)
    await click(/data-target="4"/)
    await click(/End/)
    await advance()
    await click(/Sweep/)
    await update('Sweep width', 5)
    await cue(/Create sweep/, true, 'sweep')
    await advance()
  },
  async ring() {
    await onFace('Path')
    await click(/Circle/)
    for (const n of [1, 2, 1, 2]) await click(new RegExp('data-target="' + n + '"'))
    await click(/Select/)
    await cue(/data-area/, true, 'band')
    await choose('Region operation', 'cut')
    await update('Handle dimension', 4)
    await page.locator('.coach[data-checked=true]').waitFor()
    await cue(/coach-go/)
  },
}
const chosen = process.argv
  .find((a) => a.startsWith('--only='))
  ?.slice(7)
  ?.split(',')
try {
  for (const [name, run] of Object.entries(checks)) {
    if (chosen && !chosen.includes(name)) continue
    try {
      await open(name)
      await run()
      console.log('PASS', engine, width, name)
    } catch (e) {
      console.log('FAIL', engine, width, name, e.stack?.slice(0, 510))
      console.log(
        (
          await page
            .locator('.coach')
            .innerText({ timeout: 1000 })
            .catch(() => '-')
        ).slice(0, 215),
      )
      await snap('fail-' + name)
      errors.push(name)
    }
  }
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
