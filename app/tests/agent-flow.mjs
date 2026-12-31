import { chromium } from 'playwright-core'
import { readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
import { readDrawing } from '../src/model.ts'
const base = process.argv[2] || 'http://127.0.0.1:5280/'
const offline = process.argv.includes('--offline')
const destination = process.env.PTP_GUIDE_DIR
const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] })
const call = async (name, args) => {
  const response = await fetch(new URL('mcp', base), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', method: 'tools/call', id: 1, params: { name, arguments: args } }),
  })
  assert.equal(response.status, 200)
  return (await response.json()).result.structuredContent
}
try {
  const { reviewUrl } = await call('create_example', { example: 'dial' })
  const second = await call('revise_model', {
    draft: reviewUrl,
    variables: [{ name: 'Shaft', formula: '32 mm' }],
  })
  assert.equal(second.variables.find((v) => v.name === 'Bore').value, 32.5)
  for (const [width, height] of [
    [1378, 860],
    [360, 686],
  ]) {
    const mobile = width < 700
    const context = await browser.newContext({
      viewport: { width, height },
      hasTouch: mobile,
      acceptDownloads: true,
    })
    const page = await context.newPage()
    const issues = [],
      requests = []
    page.on('pageerror', (e) => issues.push(e.message))
    page.on('request', (r) => {
      if (['http', 'https'].some((s) => r.url().startsWith(s))) requests.push([r.url(), r.method()])
    })
    page.setDefaultTimeout(12000)
    const click = (el) => (mobile ? el.tap() : el.click())
    const button = (name) => page.getByRole('button', { name, exact: true })
    const input = (name) => page.getByRole('textbox', { name, exact: true })
    const accept = button('Open editable copy')
    const shot = async (label) => {
      if (destination) await page.screenshot({ path: destination + '/handoff-' + width + '-' + label + '.png' })
    }
    const library = () =>
      page.evaluate(() =>
        JSON.parse(
          localStorage.getItem(Object.keys(localStorage).find((k) => k.endsWith('.designs.v1'))) || '[]',
        ),
      )
    const project = async () => (await library())[0]
    const saveFile = async (button) => {
      const [download] = await Promise.all([page.waitForEvent('download'), click(button)])
      assert.ok(download.suggestedFilename().endsWith('.planetopart'))
      return readDrawing(JSON.parse(await readFile(await download.path(), 'utf8')))
    }
    try {
      await page.goto(base + '?example=bearing', { timeout: 60000 })
      await button('Project menu').waitFor()
      await page.waitForFunction(() =>
        Object.keys(localStorage).some((k) => k.endsWith('.designs.v1') && JSON.parse(localStorage[k])?.length),
      )
      const original = await project()
      await page.goto(reviewUrl, { timeout: 60000 })
      await accept.waitFor()
      assert.equal(new URL(page.url()).hash, '')
      assert.equal((await project()).id, original.id)
      assert.ok(requests.every(([u, method]) => !u.includes('#draft=') && method === 'GET'))
      await click(page.locator('.review-parts button').nth(1))
      assert.ok((await page.locator('.review-features').innerText()).includes('Bearing bore'))
      await input('Shaft formula').fill('notDefined')
      assert.ok(await accept.isDisabled())
      await click(button('Rebuild preview'))
      await page.locator('.agent-alert').waitFor()
      assert.equal((await project()).id, original.id)
      await input('Shaft formula').fill('32 mm')
      await click(button('Rebuild preview'))
      await page.locator('.review-variable output').filter({ hasText: '32.5' }).waitFor()
      assert.ok(
        await page
          .locator('.review-view canvas[tabindex]')
          .evaluate((node) => !node.getContext('webgl2')?.isContextLost()),
      )
      const backup = await saveFile(button('Save project'))
      assert.equal(backup.features.find((f) => f.id === 'fit').w, 32.5)
      assert.equal(backup.features.filter((f) => f.op === 'new').length, 4)
      await click(page.locator('.review-share summary'))
      const [file] = await Promise.all([page.waitForEvent('download'), click(button('Save JSON'))])
      const json = await readFile(await file.path())
      assert.equal(file.suggestedFilename(), 'Indexing dial.draft.json')
      assert.equal(JSON.parse(json).variables[0].formula, '32 mm')
      await click(accept)
      await page.locator('.handoff').waitFor()
      const before = await project()
      assert.equal(before.name, 'Indexing dial')
      assert.notEqual(before.id, original.id)
      assert.equal(before.features.find((f) => f.id === 'socket').w, 32.5)
      assert.equal(before.parameters.links.length, 8)
      await page.waitForTimeout(280)
      await shot('editable')
      if (offline) {
        await page.waitForFunction(() => !!navigator.serviceWorker.controller)
        await context.setOffline(true)
      }
      await click(page.locator('.handoff').getByText('Variables', { exact: true }))
      await page.getByLabel('Expression 1', { exact: true }).fill('34 mm')
      await click(button('Apply changes'))
      await page.locator('.dialog.variables').waitFor({ state: 'hidden' })
      const edited = await project()
      for (const id of ['fit', 'socket']) assert.equal(edited.features.find((f) => f.id === id).w, 34.5)
      const copy = await saveFile(button('Save editable project'))
      assert.equal(copy.features.find((f) => f.id === 'fit').w, 34.5)
      await click(button('Dismiss editing tip'))
      await click(page.locator('button[title="Undo"]'))
      assert.equal((await project()).features.find((f) => f.id === 'fit').w, 32.5)
      await click(page.locator('button[title="Redo"]'))
      await page.reload({ timeout: 60000 })
      await button('Project menu').waitFor()
      assert.equal((await project()).features.find((f) => f.id === 'socket').w, 34.5)
      await click(button('Project menu'))
      await click(button('Connect agent'))
      await click(button('Copy from this design'))
      const data = page.getByLabel('Data to copy')
      await data.waitFor()
      const partial = JSON.parse(await data.inputValue())
      assert.equal(partial.features.filter((x) => x.op === 'new').length, 1)
      assert.equal(partial.features[0].id, 'ring')
      assert.equal(partial.variables.find((x) => x.name === 'Shaft').formula, '34 mm')
      assert.ok(!partial.variables.some((x) => x.name === 'Plate'))
      await click(button('Select all visible bodies'))
      assert.equal(JSON.parse(await data.inputValue()).features.length, 9)
      await shot('share')
      await click(page.getByLabel('Measurements only'))
      assert.equal(JSON.parse(await data.inputValue()).bodies.length, 4)
      await click(button('Setup'))
      await click(button('Paste a draft'))
      const userInput = page.getByLabel('Draft link or model JSON')
      await userInput.fill('https://invalid.example/untrusted')
      await click(button('Review draft'))
      await page.locator('.agent-alert').waitFor()
      assert.ok(!requests.some(([u]) => u.includes('invalid.example')))
      const recipeInput = page.getByLabel('Model JSON file')
      await recipeInput.setInputFiles({
        name: 'test.json',
        mimeType: 'application/json',
        buffer: Buffer.from('{}'),
      })
      await page.locator('.agent-alert').filter({ hasText: 'Model' }).waitFor()
      const [pick] = await Promise.all([page.waitForEvent('filechooser'), click(button('Choose JSON file'))])
      await pick.setFiles({ name: 'revised.json', mimeType: 'application/json', buffer: json })
      await accept.waitFor()
      assert.equal(await input('Shaft formula').inputValue(), '32 mm')
      assert.equal((await project()).id, before.id)
      await click(button('Insert into current'))
      await page.locator('.handoff').waitFor()
      const merged = await project()
      assert.equal(merged.features.length, before.features.length * 2)
      assert.equal(new Set(merged.features.map((f) => f.id)).size, merged.features.length)
      assert.equal(new Set(merged.parameters.variables.map((v) => v.name)).size, 8)
      assert.equal(merged.parameters.links.length, 16)
      readDrawing(merged)
      await click(page.locator('button[title="Undo"]'))
      assert.equal((await project()).features.length, before.features.length)
      assert.equal((await project()).parameters.links.length, 8)
      assert.equal((await library()).find((d) => d.id === original.id).name, original.name)
      const saved = await library()
      await click(button('CAD home'))
      for (const [name, content] of [
        ['Indexing dial.draft.json', json],
        ['from-agent.json', Buffer.from(JSON.stringify({ model: JSON.parse(json) }))],
      ]) {
        const [fromHome] = await Promise.all([page.waitForEvent('filechooser'), click(button('Open file'))])
        await fromHome.setFiles({ name, mimeType: 'application/json', buffer: content })
        await accept.waitFor()
        assert.equal(await input('Shaft formula').inputValue(), '32 mm')
        assert.deepEqual(await library(), saved)
        await page.keyboard.press('Escape')
        await page.locator('.studio-home:not([inert])').waitFor()
      }
      assert.deepEqual(await library(), saved)
      assert.deepEqual(issues, [])
      console.log(
        width,
        'review, validation, download, edits, reload, insert, undo passed',
        offline ? 'offline' : '',
      )
    } catch (e) {
      await shot('failure')
      console.error(
        issues,
        (await page.locator('.dialog.agent,.dialog.variables').allTextContents()).join().slice(-520),
      )
      throw e
    } finally {
      await context.close()
    }
  }
} finally {
  await browser.close()
}
