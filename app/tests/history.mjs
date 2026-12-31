import { chromium } from 'playwright-core'
import { pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'
const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] })
const page = await browser.newPage({ viewport: { width: 1280, height: 840 } })
const click = (name) => page.getByRole('button', { name, exact: true }).click()
const field = (name) => page.getByLabel(name, { exact: true })
const state = () => page.evaluate(() => JSON.parse(localStorage.getItem('planetopart.designs.v1'))[0])
const wait = () => page.waitForTimeout(375)
const edit = async (name, value) => {
  await field(name).fill('' + value)
  await field(name).press('Enter')
}
page.setDefaultTimeout(6500)
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
try {
  await page.goto(pathToFileURL('standalone/index.html').href + '#editor')
  await page.locator('.arrow').waitFor()
  await click('New design')
  await click('Stay in 2D')
  await wait()
  for (const [x, y] of [
    [260, 230],
    [560, 580],
    [460, 305],
    [710, 640],
  ])
    await page.mouse.click(x, y)
  await click('Combine')
  await click('Apply')
  const original = await state(),
    first = original.combines[0]
  await click('Edit operation 1')
  await click('Swap bodies')
  await click('Intersect')
  await click('Cancel combination')
  assert.deepEqual((await state()).combines[0], first)
  await click('Edit operation 1')
  await click('Swap bodies')
  await click('Intersect')
  await click('Update')
  const edited = (await state()).combines[0]
  assert.deepEqual([edited.a, edited.b, edited.op, edited.syncHeight], [first.b, first.a, 'intersect', true])
  await edit('Height', 18)
  assert.deepEqual(
    (await state()).features.map((f) => f.h),
    [18, 18],
  )
  await click('Suppress operation')
  assert.equal((await state()).combines[0].hidden, true)
  await click('Suppress operation')
  await field('Operation 1').selectOption('join')
  assert.equal((await state()).combines[0].op, 'join')
  await page.keyboard.press('Control+z')
  assert.equal((await state()).combines[0].op, 'intersect')
  await page.reload()
  await page.locator('.arrow').waitFor()
  await click('Edit operation 1')
  assert.equal(await field('Tool body').inputValue(), first.a)
  await click('Cancel combination')
  await click('New design')
  await click('Stay in 2D')
  await wait()
  for (const [x, y] of [
    [270, 250],
    [400, 420],
    [520, 425],
    [740, 640],
  ])
    await page.mouse.click(x, y)
  await click('Combine')
  await click('Intersect')
  await wait()
  assert.ok(await page.getByRole('button', { name: 'Apply' }).isDisabled())
  await field('Preview').uncheck()
  await wait()
  await click('Apply')
  await wait()
  assert.equal((await state()).combines, undefined)
  assert.ok((await page.locator('.feedback').textContent()).includes('Empty result'))
  assert.deepEqual(errors, [])
  console.log(
    'combination editing, swap, cancel, linked height, suppress, reload and empty-volume guard passed',
  )
} catch (err) {
  console.log((await page.locator('body').innerText()).slice(-550))
  await page.screenshot({ path: '../history-error.png' })
  throw err
} finally {
  await browser.close()
}
