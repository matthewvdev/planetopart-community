// Follow each live pointer through the same visible toolkit used in a blank design.
import assert from 'node:assert/strict'
import { assemblyStage } from '../src/guidedAssemblies.ts'

export async function workV8Step(page, task, mobile) {
  const stage = assemblyStage(task)
  const coach = page.locator('.coach[data-task="' + task + '"]')
  const click = (loc) => (mobile ? loc.tap() : loc.click())
  const aim = async (expected) => {
    await page.waitForFunction(
      (key) => document.querySelector('.lesson-anchor:not([hidden])')?.dataset.aim?.includes(key),
      expected,
      { timeout: 5500 },
    )
  }
  const tap = async (selector) => {
    await aim(selector)
    await click(page.locator(selector))
  }
  const side = async (open) => {
    if (mobile && (await page.locator('[title="Close sidebar"]').isVisible()) !== open)
      await tap(open ? '[title="Items and properties"]' : '[title="Close sidebar"]')
  }
  const enter = async (selector, n) => {
    await aim(selector)
    const input = page.locator(selector)
    await input.fill(String(n))
    await input.press('Enter')
  }
  try {
    assert.equal(await coach.locator('.coach-action').count(), 0)
    assert.equal(await coach.getAttribute('data-checked'), 'false')
    const variable = stage.variable
    if (variable) {
      await side(true)
      await tap('.properties .formula-button')
      const expr = '[aria-label="Expression ' + (variable.name === 'Bore' ? '1' : '2') + '"]'
      await aim(expr)
      assert.equal(await page.locator(expr).inputValue(), variable.initial)
      await page.locator(expr).fill(variable.goal + ' mm')
      await aim('=Apply changes')
      await click(page.getByRole('button', { name: 'Apply changes', exact: true }))
    }
    for (const [i, { part, field, goal }] of (stage.edits || []).entries()) {
      assert.equal(await coach.getAttribute('data-checked'), 'false')
      if (i && part !== stage.edits[i - 1].part) {
        await side(true)
        await tap('.entry[data-item-id="' + part + '"]')
      }
      if (field === 'h' || field === 'size') {
        await side(false)
        const tool = field === 'h' ? 'Extrude' : 'Chamfer'
        const selector = '.toolbar [data-help-tool="' + tool + '"]'
        if (!i || stage.edits[i - 1].field !== field) await tap(selector)
        const amount = '.context [aria-label="Tool amount"]'
        await page.locator(amount).waitFor()
        if (Number(await page.locator(amount).inputValue()) !== goal) await enter(amount, goal)
      } else {
        await side(true)
        if (['x', 'y', 'z'].includes(field) && (await page.locator('.position-fields:not([open])').count()))
          await tap('.position-fields:not([open]) > summary')
        const name = {
          w: 'Diameter',
          x: 'Horizontal',
          y: 'Vertical',
          z: 'Base offset',
          angle: 'Sweep angle',
          radius: 'Corner radius',
        }[field]
        await enter('.properties [aria-label="' + name + '"]', goal)
      }
    }
    await page
      .locator('.coach[data-task="' + task + '"][data-checked=true]')
      .waitFor({ timeout: 5000, state: 'attached' })
    await side(false)
  } catch (e) {
    const pointer = await page
      .locator('.lesson-anchor')
      .getAttribute('data-aim', { timeout: 500 })
      .catch(() => 'hidden')
    console.error(task, 'pointer', pointer, 'coach', await coach.innerText())
    throw e
  }
}
