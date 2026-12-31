// Use the same visible tools as the learner. Sketch steps call this after extrusion.
import assert from 'node:assert/strict'

const circular = { 'watch-wheel-pattern': 6, 'watch-hours': 12, 'watch-minute-ring': 60 }
const offsets = { 'watch-winder': 20.5, 'watch-lug': 1, 'watch-strap': 1.5 }

export async function toolEdit(page, task, mobile) {
  const click = (locator) => (mobile ? locator.tap() : locator.click())
  const button = (name) => page.getByRole('button', { name, exact: true })
  const field = async (panel, name, value) => {
    const input = panel.getByLabel(name, { exact: true })
    await input.fill(String(value))
    await input.press('Enter')
  }
  const properties = page.locator('aside .properties')
  const show = async () => {
    if (!(await properties.isVisible())) await click(button(mobile ? 'Items and properties' : 'Open sidebar'))
    await properties.waitFor()
  }
  const close = async () => {
    if (mobile && (await page.locator('aside').isVisible())) await click(button('Close sidebar'))
  }
  const pattern = async (mode, numbers, axis) => {
    await show()
    await click(properties.getByRole('button', { name: 'Pattern or mirror' }))
    const panel = page.locator('.dialog.pattern')
    await click(panel.getByRole('button', { name: mode, exact: true }))
    if (axis) await panel.locator('select').selectOption(axis)
    for (const [name, value] of Object.entries(numbers)) {
      await panel.locator('input[name="' + name + '"]').fill(String(value))
    }
    if (mode === 'Circular') {
      const spin = panel.locator('input[name=spin]')
      assert.ok(await spin.isChecked())
      assert.equal(await panel.locator('input[name=angle]').inputValue(), '360')
    }
    await click(panel.getByRole('button', { name: 'Create copies' }))
    await panel.waitFor({ state: 'hidden' })
  }
  if (task in circular) {
    await pattern('Circular', { count: circular[task], cx: 0, cy: task === 'watch-wheel-pattern' ? -7.5 : 0 })
  } else if (task === 'watch-hole-row') {
    await pattern('Linear', { count: 3, spacing: 7, angle: -90 })
  } else if (task === 'watch-reflect') {
    // The guide leaves the source lug selected for each individual operation.
    await pattern('Mirror', { offset: 0 }, 'yz')
    await pattern('Mirror', { offset: 0 }, 'xz')
    await pattern('Mirror', { offset: 0 }, 'xz')
  } else if (task === 'watch-reflect-strap') {
    await pattern('Mirror', { offset: 0 }, 'xz')
  } else if (task === 'watch-hour-angle' || task === 'watch-minute-angle') {
    await close()
    const move = page.locator('.toolbar').getByRole('button', { name: 'Move', exact: true })
    await move.scrollIntoViewIfNeeded()
    await click(move)
    await click(page.locator('.context').getByRole('button', { name: 'By value', exact: true }))
    const hand = page.locator('.dialog.transform')
    const hour = task === 'watch-hour-angle'
    assert.equal(await hand.getByLabel('Turn around').inputValue(), 'z')
    await field(hand, 'Move X', hour ? -4.1 : 6.06)
    await field(hand, 'Move Y', hour ? -2.13 : -3.5)
    await field(hand, 'Turn by', hour ? 55 : -60)
    await click(hand.getByRole('button', { name: 'Move 1 body' }))
    await hand.waitFor({ state: 'hidden' })
  } else if (task in offsets) {
    await show()
    if (!(await properties.getByLabel('Base offset').isVisible())) {
      await click(properties.locator('summary').filter({ hasText: 'Position' }))
    }
    await field(properties, 'Base offset', offsets[task])
    if (task === 'watch-lug') {
      await properties.getByLabel('Operation', { exact: true }).selectOption('join')
      const target = properties.getByLabel('Target', { exact: true })
      if (await target.isVisible()) assert.equal(await target.evaluate((select) => select.selectedIndex), 0)
    }
    if (task === 'watch-strap') await field(properties, 'Corner radius', 1.5)
  } else throw Error('Unexpected watch tool ' + task)
  await close()
}
