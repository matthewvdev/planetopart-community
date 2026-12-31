// Bring a single-body suggestion into a modified assembly, retaining local work.
import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import { starters } from '../src/agent/templates.ts'
import { compileRecipe } from '../src/agent/recipe.ts'
import { draftHash } from '../src/agent/transfer.ts'
import { recipeFromBodies } from '../src/agent/share.ts'
import { readDrawing } from '../src/model.ts'
const root = process.argv[2] || 'http://127.0.0.1:5281/'
const output = process.env.PTP_GUIDE_DIR
const sample = structuredClone(starters.find((s) => s.id === 'dial').model)
sample.name = 'Working copy'
sample.features.push({
  id: 'hand',
  shape: 'box',
  width: 12,
  height: 4,
  depth: 10,
  x: 65,
  name: 'Extra pad',
  color: '#00bbaa',
})
const starting = await draftHash(compileRecipe(sample))
const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] })
try {
  for (const [width, height] of [
    [1366, 896],
    [320, 660],
  ]) {
    const mobile = width === 320
    const context = await browser.newContext({ viewport: { width, height }, hasTouch: mobile })
    const page = await context.newPage()
    const errors = [],
      external = []
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('request', (r) => {
      if (r.method() !== 'GET' || (r.url().startsWith('http') && !r.url().startsWith(root)))
        external.push(r.url())
    })
    page.setDefaultTimeout(13000)
    const button = (name) => page.getByRole('button', { name, exact: true })
    const click = (target) => (mobile ? target.tap() : target.click())
    const current = () =>
      page.evaluate(
        () => JSON.parse(localStorage[Object.keys(localStorage).find((k) => k.endsWith('.designs.v1'))])[0],
      )
    const shot = async (name) => {
      if (output) await page.screenshot({ path: output + '/variable-' + name + '-' + width + '.png' })
    }
    const enter = async (model) => {
      const fragment = await draftHash(compileRecipe(model))
      await page.evaluate((fragment) => (location.hash = fragment), fragment)
      await click(button('Compare variables'))
      await page.locator('.agent-revision').waitFor()
    }
    try {
      await page.goto(root + starting)
      await click(button('Open editable copy'))
      await click(button('Dismiss editing tip'))
      const before = await current()
      const one = recipeFromBodies(before, ['ring'])
      assert.equal(one.features.filter((f) => f.op === 'new').length, 1)
      const remote = {
        ...one,
        name: 'Agent ring',
        variables: one.variables.map((v) => ({
          ...v,
          formula: v.name === 'Shaft' ? '36 mm' : v.name === 'Gap' ? '0.9 mm' : v.formula,
        })),
      }
      if (process.argv.includes('--offline')) {
        await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller))
        await context.setOffline(true)
      }
      const unknown = structuredClone(remote)
      unknown.variables.push({ name: 'Stock', formula: '38 mm' })
      unknown.variables.find((v) => v.name === 'Shaft').formula = 'Stock'
      unknown.variables.find((v) => v.name === 'Bore').formula = '39 mm'
      await enter(unknown)
      assert.match(await page.locator('.revision-note').innerText(), /Bore would become fixed.*Shaft or Gap/)
      const commit = button('Apply selected formulas')
      const select = (name) => click(page.getByRole('checkbox', { name: 'Use ' + name }))
      assert.ok(await commit.isDisabled())
      await select('Shaft')
      await page.locator('.revision-result [role=alert]').waitFor()
      assert.ok(await commit.isDisabled())
      await click(button('Cancel'))
      assert.deepEqual(await current(), before)
      await page.keyboard.press('Escape')
      await page.locator('.dialog.agent').waitFor({ state: 'hidden' })
      await enter(remote)
      await select('Shaft')
      await button('After').waitFor()
      const canvas = page.locator('.agent-revision .review-view canvas[tabindex]')
      await canvas.press('ArrowRight')
      for (const label of ['Before', 'After', 'Before', 'After']) {
        await click(button(label))
        assert.ok(await canvas.evaluate((node) => !node.getContext('webgl2')?.isContextLost()))
        assert.ok(await button('Explode').isVisible())
      }
      await click(button('Explode'))
      await click(button('Assemble'))
      const changes = await page.locator('.revision-result').innerText()
      assert.match(changes, /30.5 → 36.5/)
      assert.match(changes, /bodies affected · 3/)
      assert.doesNotMatch(changes, /Extra pad/)
      assert.ok(
        await page
          .locator('.agent-inset,.revision-choices,.agent-commit')
          .evaluateAll((list) => list.every((n) => n.scrollWidth <= n.clientWidth + 1)),
      )
      await shot('proposed')
      assert.deepEqual(await current(), before)
      await click(commit)
      await page.locator('.dialog.agent').waitFor({ state: 'hidden' })
      const changed = await current()
      readDrawing(changed)
      assert.equal(changed.id, before.id)
      assert.equal(changed.name, 'Working copy')
      assert.equal(changed.features.length, before.features.length)
      assert.deepEqual(changed.features.at(-1), before.features.at(-1))
      assert.deepEqual(changed.parameters.links, before.parameters.links)
      assert.equal(changed.parameters.variables.find((v) => v.name === 'Gap').formula, '0.25 mm')
      const opening = async () => (await current()).features.find((f) => f.id === 'socket').w
      assert.equal(await opening(), 36.5)
      await click(page.locator('button[title="Undo"]'))
      assert.equal(await opening(), 30.5)
      await click(page.locator('button[title="Redo"]'))
      await page.reload()
      await button('Project menu').waitFor()
      assert.equal(await opening(), 36.5)
      assert.deepEqual(errors, [])
      assert.deepEqual(external, [])
      console.log(
        width,
        'matched one body, selected Shaft alone, preserved extra pad, three affected bodies, cancel, missing dependency, undo, redo, reload passed',
      )
    } catch (error) {
      await shot('failure')
      console.error(errors, (await page.locator('.dialog.agent').allTextContents()).join().slice(-560))
      throw error
    } finally {
      await context.close()
    }
  }
} finally {
  await browser.close()
}
