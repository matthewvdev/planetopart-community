// Exercise only exposed CAD actions. Never insert the saved example or replace
// the editor state. A real click (or a touch) on each marker draws the sketch.
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { watchProfiles, seeds } from '../src/watchModel.ts'
import { toolEdit } from './watch-tools.mjs'

export const strokes = new Set(
  [
    'outline',
    'seat',
    'insert',
    'window',
    'rotor',
    'wheel-bore',
    'jewel',
    'index',
    'minute-dot',
    'hour-hand',
    'minute-hand',
    'hub',
    'winder',
    'lug',
    'strap',
    'hole',
  ].map((s) => 'watch-' + s),
)
export async function readLocal(page) {
  return page.evaluate(() => {
    const key = Object.keys(localStorage).find((k) => k.endsWith('.designs.v1'))
    return JSON.parse(localStorage.getItem(key))[0]
  })
}
export async function workWatchStep(page, task, mobile, out) {
  const coach = page.locator('.coach[data-task="' + task + '"]')
  const view = page.viewportSize()
  let drew = false
  const shot = async (suffix) => {
    if (out) await page.screenshot({ path: join(out, task + '-' + suffix + '-' + view.width + '.png') })
  }
  const point = async (n) => {
    const loc = page.locator('#guides [data-target="' + n + '"] > circle').first()
    await loc.waitFor({ timeout: 3000 })
    const box = await loc.boundingBox()
    const x = box.x + box.width / 2,
      y = box.y + box.height / 2
    assert.ok(
      x > 0 && x < view.width && y > 0 && y < view.height,
      task + ' target ' + n + ' outside canvas ' + x + ' ' + y,
    )
    if (mobile) await page.touchscreen.tap(x, y)
    else await page.mouse.click(x, y)
    await page.waitForTimeout(130)
  }
  try {
    await coach.waitFor()
    await page.waitForTimeout(360)
    const start = await readLocal(page)
    if (task === 'watch-outline') {
      assert.equal(start.features.length, 0)
      await shot('start')
    }
    const click = async (loc) => (mobile ? loc.tap() : loc.click())
    const toolbar = async (name) => {
      const button = page.locator('.toolbar [data-help-tool="' + name + '"]')
      await page.waitForFunction(
        (name) =>
          document
            .querySelector('.lesson-anchor:not([hidden])')
            ?.dataset.aim?.includes('data-help-tool="' + name + '"'),
        name,
        { timeout: 3100 },
      )
      assert.ok(
        await button.evaluate((el) => {
          const r = el.getBoundingClientRect()
          return el.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2))
        }),
        task + ' toolbar button ' + name + ' should be in view',
      )
      if (['watch-chamfer', 'watch-raise', 'watch-outline', 'watch-hour-angle'].includes(task))
        await shot('tool')
      await click(button)
      await page.waitForTimeout(150)
    }
    const amount = async (n) => {
      const input = page.locator('.context [aria-label="Tool amount"]')
      await input.waitFor({ timeout: 3000 })
      await input.fill(String(n))
      await input.press('Enter')
      await page.waitForTimeout(160)
    }
    const profile = watchProfiles[task]
    assert.equal(await coach.locator('.coach-action').count(), 0)
    assert.equal(await coach.getAttribute('data-checked'), 'false')
    if (profile) {
      await toolbar(profile.shape === 'circle' ? 'Circle' : 'Rectangle')
      if (['watch-outline', 'watch-insert', 'watch-index', 'watch-hour-hand', 'watch-hole'].includes(task))
        await shot('dots')
      await point(1)
      assert.equal(await coach.getAttribute('data-checked'), 'false')
      await point(2)
      drew = true
      await page.waitForTimeout(230)
      if (profile.h) {
        await toolbar('Extrude')
        const kind = page.locator('.context [aria-label="Extrusion type"]')
        if (profile.through) await kind.selectOption('through')
        else {
          if (profile.from && profile.op === 'new') await kind.selectOption('new')
          await amount(profile.op === 'cut' ? -profile.h : profile.h)
        }
        if (['watch-winder', 'watch-lug', 'watch-strap'].includes(task)) await toolEdit(page, task, mobile)
      }
    } else if (task === 'watch-raise') {
      await toolbar('Extrude')
      await amount(6)
    } else if (task === 'watch-chamfer') {
      await toolbar('Chamfer')
      assert.equal(await page.locator('.context [aria-label="Finish edges"]').inputValue(), 'top')
      assert.equal(await coach.getAttribute('data-checked'), 'false', 'Default bevel must not pass')
      await shot('distance')
      await amount(0.8)
    } else if (task === 'watch-paint') {
      if (mobile) await click(page.locator('[title="Items and properties"]'))
      await page.locator('[aria-label="Midnight blue"]').waitFor()
      await page.waitForTimeout(220)
      await shot('color')
      await click(page.locator('[aria-label="Midnight blue"]'))
      if (mobile) await click(page.locator('[title="Close sidebar"]'))
    } else if (task in seeds || task.endsWith('-angle')) {
      await toolEdit(page, task, mobile)
    } else throw Error('Unknown tool task ' + task)
    await page.waitForTimeout(210)
    assert.equal(await coach.getAttribute('data-checked'), 'true', task + ' ' + (await coach.innerText()))
    assert.equal(drew, strokes.has(task), task + ' must use the intended real sketch tool')
    const doc = await readLocal(page)
    assert.equal(doc.id, start.id)
    if (task === 'watch-outline') {
      assert.equal(doc.features.length, 1)
      assert.equal(doc.features[0].shape, 'circle')
      assert.equal(doc.features[0].h, 0)
      assert.ok(Math.abs(doc.features[0].w - 42) < 0.05)
    }
    if (task === 'watch-raise') assert.equal(doc.features[0].h, 6)
    if (
      [
        'watch-outline',
        'watch-raise',
        'watch-insert',
        'watch-jewel',
        'watch-minute-ring',
        'watch-hub',
        'watch-hole-row',
      ].includes(task)
    )
      await shot('done')
    if (process.env.PTP_WATCH_PROGRESS) console.log(view.width, task, 'checked', doc.features.length)
  } catch (error) {
    await shot('error')
    console.error('Watch workflow', task, view.width, await coach.innerText().catch(() => 'no coach'))
    throw error
  }
}
