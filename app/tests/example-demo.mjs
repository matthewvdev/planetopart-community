import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
const base = process.argv[2] || 'http://127.0.0.1:5280/'
const dest = process.env.PTP_GUIDE_DIR
const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] })
try {
  for (const [width, height] of [
    [1366, 838],
    [320, 600],
  ]) {
    const mobile = width < 800
    const page = await browser.newPage({ viewport: { width, height }, hasTouch: mobile })
    page.setDefaultTimeout(9000)
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    const click = async (loc) => (mobile ? loc.tap() : loc.click())
    const aim = async (key) =>
      page.waitForFunction(
        (key) => document.querySelector('.lesson-anchor:not([hidden])')?.dataset.aim?.includes(key),
        key,
      )
    const guided = async (selector) => {
      await aim(selector)
      await click(page.locator(selector))
    }
    const enter = async (selector, n) => {
      await aim(selector)
      const el = page.locator(selector)
      await el.fill(String(n))
      await el.press('Enter')
    }
    const shot = async (name) => {
      if (dest) await page.screenshot({ path: dest + '/demo-' + width + '-' + name + '.png' })
    }
    const bar = page.locator('.example-demo')
    const done = page.locator('.example-demo.complete')
    // The controller includes a mesh and lives in IndexedDB only. Read the
    // committed designs, using the active ID rather than localStorage order.
    const library = () =>
      page.evaluate(async () => {
        const key = Object.keys(localStorage).find((k) => k.endsWith('.designs.v1.active'))
        const active = localStorage.getItem(key)
        const request = (job) =>
          new Promise((ok, fail) => {
            job.onerror = () => fail(job.error)
            job.onsuccess = () => ok(job.result)
          })
        const db = await request(indexedDB.open(key.replace('.designs.v1.active', '.archive')))
        try {
          const rows = await request(db.transaction('projects').objectStore('projects').getAll())
          const projects = rows.map((r) => ({
            id: r.id,
            features: r.features.map(({ id, h, w, z, hidden }) => ({ id, h, w, z, hidden })),
          }))
          const open = projects.find((p) => p.id === active)
          if (!open) throw Error('No stored active design.')
          return [open, ...projects.filter((p) => p.id !== active)]
        } finally {
          db.close()
        }
      })
    const tasks = ['outline', 'watch-outline', 'v8-pin']
    let watchId

    for (const [i, slug] of ['controller', 'watch', 'v8'].entries()) {
      try {
        await page.goto(base + '?home=1', { timeout: 45000 })
        await click(page.locator(mobile ? '.sample-demo' : '.sample-model').nth(i))
        await bar.waitFor()
        assert.equal(await page.locator('.coach').count(), 0)
        assert.equal(await bar.getAttribute('data-demo'), slug)
        if (!mobile) await click(bar.getByText('Try it'))
        if (i === 0) {
          await guided('.toolbar [data-help-tool="Extrude"]')
          await shot('dial')
          await enter('.context [aria-label="Tool amount"]', 12)
        } else if (i === 1) {
          if (mobile) await guided('[title="Items and properties"]')
          await guided('.properties .formula-button')
          const field = '[aria-label="Expression 2"]'
          await aim(field)
          await shot('variables')
          await page.locator(field).fill('1.35 mm')
          await aim('=Apply changes')
          await click(page.getByRole('button', { name: 'Apply changes', exact: true }))
        } else {
          await guided('.toolbar [data-help-tool="Measure"]')
          await guided('[title="Section view (X)"]')
          const xz = page.getByRole('button', { name: 'XZ', exact: true })
          if ((await xz.getAttribute('aria-pressed')) !== 'true') {
            await aim('=XZ')
            await click(xz)
          }
          await enter('[aria-label="Section position"]', -69)
        }
        await done.waitFor()
        assert.equal(await bar.evaluate((n) => n.scrollWidth > n.clientWidth + 1), false)
        if (i === 2) await click(page.getByRole('button', { name: 'Face plane' }))
        await page.waitForTimeout(500)
        await shot(slug)
        if (i !== 2 && !mobile) {
          await page.keyboard.press('Control+z')
          await page.locator('.example-demo.running').waitFor()
          await page.keyboard.press('Control+Shift+z')
          await done.waitFor()
        }
        assert.ok(await bar.getByText('Done', { exact: true }).isVisible())
        if (mobile) {
          assert.equal(await page.locator('[title="Close sidebar"]').count(), 0)
          assert.ok(await page.locator('.viewport canvas').count())
        }
        const edited = (await library())[0]
        if (i === 0) assert.equal(edited.features.find((f) => f.id === 'dial').h, 12)
        if (i === 1) assert.equal(edited.features.find((f) => f.id === 'bar1').w, 1.35)
        const next = bar.locator('.demo-next')
        assert.match(await next.getAttribute('aria-label'), /^Tutorial · .+ · (22|27|18) steps$/)
        await click(next)
        await bar.waitFor({ state: 'hidden' })
        await page.locator('.coach[data-task="' + tasks[i] + '"][data-checked=false]').waitFor()
        const projects = await library()
        assert.notEqual(projects[0].id, edited.id)
        assert.deepEqual(projects.find((p) => p.id === edited.id).features, edited.features)
        if (i === 1) watchId = projects[0].id
        console.log(width, slug, 'passed')
      } catch (e) {
        await shot('failed-' + slug)
        console.error(
          width,
          slug,
          await bar.textContent({ timeout: 1200 }).catch(() => ''),
          await page
            .locator('.lesson-anchor')
            .first()
            .getAttribute('data-aim', { timeout: 1000 })
            .catch(() => ''),
          errors,
        )
        throw e
      }
    }
    await page.goto(base + '?demo=watch')
    await page.locator('.example-demo.running').waitFor()
    if (mobile) await guided('[title="Items and properties"]')
    await guided('.properties .formula-button')
    await page.getByLabel('Expression 2', { exact: true }).fill('1.35 mm')
    await click(page.getByRole('button', { name: 'Apply changes', exact: true }))
    await done.waitFor()
    await click(bar.getByRole('button', { name: /^Resume · Mechanical wristwatch · 1\/27/ }))
    await page.locator('.coach[data-task="watch-outline"]').waitFor()
    assert.equal((await library())[0].id, watchId)
    await page.goto(base + '?demo=controller')
    await guided('.toolbar [data-help-tool="Extrude"]')
    await enter('.context [aria-label="Tool amount"]', 12)
    await done.waitFor()
    await click(bar.getByText('Done', { exact: true }))
    await bar.waitFor({ state: 'hidden' })
    assert.equal((await library())[0].features.find((f) => f.id === 'dial').h, 12)
    assert.equal(await page.locator('.coach').count(), 0)
    console.log(width, 'Lesson handoff preserved demo and resumed the saved watch. Done kept the edited dial.')
    await page.goto(base + '?demo=watch')
    await page.locator('.example-demo.running').waitFor()
    assert.ok(!page.url().includes('demo='))
    await click(page.getByLabel('Dismiss quick demo'))
    assert.deepEqual(errors, [])
    await page.close()
  }
} finally {
  await browser.close()
}
