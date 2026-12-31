import { chromium } from 'playwright-core'
import { pathToFileURL } from 'node:url'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] })
const page = await browser.newPage({
  viewport: { width: 1360, height: 880 },
  hasTouch: true,
  acceptDownloads: true,
})
const button = (name) => page.getByRole('button', { name, exact: true })
const click = (name) => button(name).click()
const field = (name) => page.getByLabel(name, { exact: true })
const wait = () => page.waitForTimeout(500)
const edit = async (name, value) => {
  await field(name).fill(String(value))
  await field(name).press('Enter')
}
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
page.setDefaultTimeout(9700)
const state = () => page.evaluate(() => JSON.parse(localStorage.getItem('planetopart.designs.v1'))[0])
const add = async (i, k, v) => {
  await click('Add variable')
  await field('Variable name ' + i).fill(k)
  await field('Expression ' + i).fill(v)
}
const applied = async () => {
  await click('Apply changes')
  await wait()
  if (await page.locator('.dialog.variables').isVisible())
    throw Error(await page.locator('.dialog.variables').innerText())
}
try {
  await page.goto(pathToFileURL('standalone/index.html').href + '#editor')
  await page.locator('.arrow').waitFor()
  await click('Base plate')
  await click('Variables')
  await add(1, 'pitch', '1/2 in')
  await add(2, 'stock', 'pitch * 10')
  await click('Link dimension')
  await field('Dimension 1').selectOption('part:plate:w')
  await field('Formula 1').fill('stock + 1mm')
  await page.screenshot({ path: '../variables.png' })
  await applied()
  assert.equal((await state()).features[0].w, 128)
  await edit('Height', 'pitch')
  assert.equal((await state()).parameters.links.length, 2)
  assert.equal((await state()).features[1].z, 12.7)
  await wait()
  await page.screenshot({ path: '../formula.png' })
  await click('Variables')
  await field('Expression 1').fill('stock')
  assert.match(await page.locator('.variable-footer .error').innerText(), /Circular/)
  assert.equal(await button('Apply changes').isDisabled(), true)
  await field('Expression 1').fill('15 mm')
  await applied()
  const resized = await state()
  assert.equal(resized.features[0].w, 151)
  assert.equal(resized.features[1].z, 15)
  await click('Undo')
  assert.equal((await state()).features[0].w, 128)
  await click('Redo')
  await page.reload()
  await field('Width').waitFor()
  await field('Width').focus()
  assert.equal(await field('Width').inputValue(), 'stock + 1mm')
  await edit('Width', '146')
  assert.equal((await state()).parameters.links.length, 1)
  await page.setViewportSize({ width: 320, height: 568 })
  await field('Project menu').click()
  await click('Variables')
  await field('Expression 1').fill('18')
  await page.screenshot({ path: '../variables-phone.png' })
  await applied()
  assert.equal((await state()).features[0].w, 146)
  assert.equal((await state()).features[1].z, 18)
  assert.deepEqual(errors, [])
  console.log('Shared variables, formula in Properties, cycle warning, undo/reload and phone edits passed')
} finally {
  await browser.close()
}
