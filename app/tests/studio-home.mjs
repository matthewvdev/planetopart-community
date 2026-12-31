// node tests/studio-home.mjs [URL] [optional screenshot directory]
import { workBuildStep } from './build-tools.mjs'
import { courses } from '../src/courseCatalog.ts'
import { chromium } from 'playwright-core'
import { pathToFileURL } from 'node:url'
import { join } from 'node:path'
import assert from 'node:assert/strict'
const url = process.argv[2] || pathToFileURL('standalone/index.html').href
const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] })
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  const errors = []
  page.setDefaultTimeout(16000)
  page.on('pageerror', (e) => errors.push(e.message))
  const button = (name) => page.getByRole('button', { name, exact: true })
  const home = page.locator('.studio-home')
  const coach = page.locator('.coach')
  const goHome = async () => {
    await button('CAD home').click()
    await home.waitFor()
  }
  const dismiss = async () => {
    await page.keyboard.press('Escape')
    await page.locator('.dialog').waitFor({ state: 'hidden' })
  }
  const stats = async (builds, skills) => {
    await home.waitFor()
    const counts = await page.locator('.studio-progress strong').allTextContents()
    assert.deepEqual(counts, [builds + ' / ' + courses.length + ' complete', skills + ' / 15 complete'])
  }
  const checkLayout = async (name) => {
    await page.evaluate(async () => {
      await document.fonts.ready
      await Promise.all([...document.images].map((i) => i.decode().catch(() => {})))
    })
    assert.deepEqual(
      await page
        .locator(
          '.studio-home,.studio-route,.studio-caption,.studio-extra button,.sample-actions button,.studio-sample,.dialog,.build-row,.course,.course-labs button',
        )
        .evaluateAll((nodes) => nodes.filter((n) => n.scrollWidth > n.clientWidth + 2).map((n) => n.className)),
      [],
    )
    if (process.argv[3]) await page.screenshot({ path: join(process.argv[3], name + '.png') })
  }
  await page.goto(url)
  await stats(0, 0)
  for (const [width, height] of [
    [1440, 900],
    [390, 844],
    [320, 650],
    [930, 700],
  ]) {
    await page.setViewportSize({ width, height })
    await checkLayout('home' + width)
    await button('Guided builds').click()
    await checkLayout('builds' + width)
    await button('Skill practice').click()
    await checkLayout('practice' + width)
    await dismiss()
  }
  await page.setViewportSize({ width: 1366, height: 900 })
  await button('Make a model').click()
  await home.waitFor({ state: 'hidden' })
  await page.getByTitle('Untitled', { exact: true }).waitFor()
  await page.reload()
  await page.getByTitle('Untitled', { exact: true }).waitFor()
  assert.equal(await home.count(), 0)
  await goHome()
  await page.locator('.studio-recents button').first().click()
  await goHome()
  await button('Guided builds').click()
  await page.locator('.build-row').first().click()
  await button('Tutorial steps').click()
  await page.locator('.coach-index button').last().click()
  await workBuildStep(page, 'tag-bevel', false)
  await coach.locator('.coach-go:enabled').click()
  await page.locator('.course-result').waitFor()
  assert.match(await page.locator('.learn-filter').innerText(), new RegExp('0 of ' + courses.length))
  await button('Go to step 1').click()
  for (const task of courses[0].steps) {
    await workBuildStep(page, task, false)
    await coach.locator('.coach-go:enabled').click()
  }
  await button('Keep editing').click()
  await goHome()
  await stats(1, 0)
  await button('Skill practice').click()
  await page.locator('.course-labs button').first().click()
  await page.locator('.toolbar [data-help-tool="Combine"]').click()
  await button('Apply').click()
  await coach.locator('.coach-go:enabled').click()
  await page.locator('.course-result').waitFor()
  await page.getByRole('checkbox', { name: 'Unfinished only' }).check()
  assert.equal(await page.locator('.course-labs button').count(), 14)
  await button('Keep editing').click()
  await goHome()
  await page.reload()
  await stats(1, 1)
  await checkLayout('progress')
  await button('My designs').click()
  const rows = page.locator('.library-entry')
  const prior = await rows.count()
  await rows.nth(1).locator('button.icon').click()
  await button('Delete design').click()
  await stats(1, 1)
  await button('My designs').click()
  assert.equal(await rows.count(), prior - 1)
  await rows.first().locator('button.icon').click()
  await button('Delete design').click()
  await stats(1, 1)
  await page.reload()
  await stats(1, 1)
  await page.goto(url + '?tutorial=finished')
  await page.getByTitle('Desktop controller', { exact: true }).waitFor()
  await goHome()
  await stats(1, 1)
  await page.goto(url + '?tutorial=tag')
  await coach.waitFor()
  await goHome()
  await stats(1, 1)
  await button('Guided builds').click()
  await page.getByRole('checkbox', { name: 'Unfinished only' }).check()
  assert.equal(await page.locator('.build-row').count(), courses.length - 1)
  assert.deepEqual(errors, [])
  console.log('Home layout, blank design, reload, skips, completion, filtering, deletion and replay passed.')
} finally {
  await browser.close()
}
