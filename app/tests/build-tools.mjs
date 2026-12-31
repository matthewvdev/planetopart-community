// Exercise the CAD controls that each guide points to, including touch on a narrow phone.
import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright-core'
import { builds } from '../src/guidedBuilds.ts'

const fields = {
  'tag-start': { 'Tool amount': 4 },
  'tag-corners': { 'Corner radius': 9 },
  'tag-hole': { 'Hole center X': -21 },
  'tag-bevel': { 'Tool amount': 1 },
  'tray-start': { 'Tool amount': 20 },
  'tray-corners': { 'Corner radius': 8 },
  'tray-left': { 'Extrusion type': 'cut', 'Tool amount': 17, 'Corner radius': 4 },
  'tray-right': { Horizontal: 24 },
  'spacer-start': { 'Tool amount': 5 },
  'spacer-shoulder': { 'Tool amount': 13 },
  'spacer-bore': { 'Hole diameter': 12 },
  'spacer-bevel': { 'Tool amount': 1 },
  'gears-start': { 'Driver teeth': 20 },
  'gears-driver': { 'Driver bore': 5 },
  'gears-pair': {},
  'gears-driven': { 'Driven bore': 8 },
}

export async function workBuildStep(page, task, mobile) {
  const coach = page.locator('.coach[data-task="' + task + '"]')
  const click = (locator) => (mobile ? locator.tap() : locator.click())
  await coach.waitFor()
  assert.equal(await coach.locator('.coach-action').count(), 0)
  assert.ok(await coach.locator('.coach-go').isDisabled(), task)
  const used = []
  try {
    for (let i = 0; i < 16; i++) {
      const info = await page
        .waitForFunction(
          (prev) => {
            const anchor = document.querySelector('.lesson-anchor')
            if (document.querySelector('.coach[data-checked=true]')) return { done: true }
            if (!anchor || !anchor.offsetWidth || !anchor.dataset.aim || anchor.dataset.aim === prev) return
            // The stage replaces its SVG while the camera settles. Read the live
            // target and cue in the same animation frame, before the node detaches.
            const aim = anchor.dataset.aim
            const target = aim.includes('data-target') ? document.querySelector(aim) : anchor
            const rect = target?.getBoundingClientRect()
            if (!rect?.width || !rect.height) return
            return { aim, x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 }
          },
          used.at(-1),
          { timeout: 4500 },
        )
        .then((res) => res.jsonValue())
      if (info.done) break
      const { aim, x, y } = info
      assert.doesNotMatch(aim, /coach|Undo/, task + ' ' + used.join(', '))
      if (process.env.DEBUG_BUILDS) console.log(task, aim)
      used.push(aim)
      if (aim.includes('data-target')) {
        if (mobile) await page.touchscreen.tap(x, y)
        else await page.mouse.click(x, y)
        continue
      }
      const loc = aim.startsWith('=')
        ? page.getByRole('button', { name: aim.slice(1), exact: true })
        : page.locator(aim).filter({ visible: true }).first()
      const kind = await loc.evaluate((el) => el.tagName)
      if (['INPUT', 'SELECT'].includes(kind)) {
        const label = await loc.getAttribute('aria-label')
        const value = fields[task][label]
        assert.notEqual(value, undefined, task + ' ' + label)
        if (kind === 'SELECT') await loc.selectOption(value)
        else {
          await click(loc)
          await loc.fill(String(value))
          await loc.press('Enter')
        }
      } else {
        assert.ok(x >= 0 && x < page.viewportSize().width && y >= 0 && y < page.viewportSize().height)
        await click(loc)
      }
    }
    await page.locator('.coach[data-task="' + task + '"][data-checked=true]').waitFor()
    if (mobile && (await page.locator('[title="Close sidebar"]').isVisible()))
      await click(page.locator('[title="Close sidebar"]'))
    for (const field of Object.keys(fields[task]))
      assert.ok(
        used.some((a) => a.includes('aria-label="' + field + '"')),
        task + ' missing ' + field,
      )
    if (task.endsWith('-bevel')) assert.ok(used.some((a) => a.includes('data-help-tool="Chamfer"')))
    if (task === 'tag-hole' || task === 'spacer-bore')
      assert.ok(used.some((a) => a.includes('data-help-tool="Hole"')))
    if (task === 'gears-pair') assert.ok(used.some((a) => a.includes('Set ratio 2 to 1')))
  } catch (e) {
    console.error(
      task,
      used,
      await coach.innerText().catch(() => ''),
      await page
        .locator('.lesson-anchor')
        .getAttribute('data-aim', { timeout: 200 })
        .catch(() => ''),
    )
    if (process.env.DEBUG_BUILDS)
      await page.screenshot({ path: '/tmp/ptp-build-' + page.viewportSize().width + '.png' })
    throw e
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const url = new URL(process.argv[2] || pathToFileURL('standalone/index.html'))
  const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] })
  try {
    for (const [width, height] of [
      [1366, 900],
      [320, 660],
    ]) {
      if (process.env.BUILD_WIDTH && width !== Number(process.env.BUILD_WIDTH)) continue
      const mobile = width < 500
      const page = await browser.newPage({ viewport: { width, height }, hasTouch: mobile, isMobile: mobile })
      page.setDefaultTimeout(6500)
      const errors = []
      page.on('pageerror', (e) => errors.push(e.message))
      for (const { id, steps } of builds) {
        if (process.env.BUILD_ONLY && !process.env.BUILD_ONLY.includes(id)) continue
        if (!process.env.BUILD_CHECKPOINTS) {
          url.searchParams.set('tutorial', id)
          await page.goto(url.href)
        }
        for (const task of steps) {
          if (process.env.BUILD_CHECKPOINTS) {
            url.searchParams.set('tutorial', task)
            await page.goto(url.href)
          }
          await workBuildStep(page, task, mobile)
          const next = page.locator('.coach-go')
          if (mobile) await next.tap()
          else await next.click()
        }
        console.log(width, id, 'passed')
      }
      if (!process.env.BUILD_ONLY) {
        // Enter an incorrect value, then recover through the same editor field.
        url.searchParams.set('tutorial', 'tag-corners')
        await page.goto(url.href)
        if (mobile) await page.locator('[title="Items and properties"]').tap()
        const radius = page.locator('[aria-label="Corner radius"]')
        await radius.fill('8')
        await radius.press('Enter')
        assert.ok(await page.locator('.coach-go').isDisabled())
        await workBuildStep(page, 'tag-corners', mobile)
        // Place the ring hole at the wrong location. Reopening Hole should edit it,
        // not add a second hole or accept the incorrect cut.
        const click = (loc) => (mobile ? loc.tap() : loc.click())
        await click(page.locator('.coach-go'))
        await click(page.locator('.toolbar [data-help-tool="Hole"]'))
        await click(page.getByRole('button', { name: 'At face center', exact: true }))
        await click(page.locator('.hole-panel .loft-apply .primary'))
        await workBuildStep(page, 'tag-hole', mobile)
        if (mobile) await page.locator('[title="Items and properties"]').tap()
        assert.equal(await page.locator('.entry[data-item-id]').count(), 2)
        console.log(width, 'wrong corner and hole recovery passed')
      }
      assert.deepEqual(errors, [])
      await page.close()
    }
  } finally {
    await browser.close()
  }
}
