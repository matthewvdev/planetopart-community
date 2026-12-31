// node tests/guided-builds.mjs [editor URL]
// Each size uses an isolated browser context with a fresh design library.
import { workBuildStep } from './build-tools.mjs'
import { workV8Step } from './v8-workflow.mjs'
import { workWatchStep } from './watch-workflow.mjs'
import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright-core'
import { assemblyCourses, isAssemblyStep } from '../src/guidedAssemblies.ts'
import { builds } from '../src/guidedBuilds.ts'
import { courses } from '../src/courseCatalog.ts'

const url = new URL(process.argv[2] || pathToFileURL('standalone/index.html'))
const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] })
async function check(width, height) {
  const mobile = width < 500
  const page = await browser.newPage({ viewport: { width, height }, hasTouch: mobile })
  page.setDefaultTimeout(20000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const click = (locator) => (mobile ? locator.tap() : locator.click())
  const go = async (tutorial) => {
    const to = new URL(url)
    if (tutorial) to.searchParams.set('tutorial', tutorial)
    await page.goto(to.href, { timeout: 60000 })
  }
  const row = (title) => page.locator('.build-row').filter({ hasText: title })
  const filter = page.getByRole('checkbox', { name: 'Unfinished only' })
  const total = async (n) => {
    await filter.waitFor()
    assert.equal(
      await page.locator('.learn-filter span').innerText(),
      n + ' of ' + courses.length + ' complete',
    )
  }
  const fits = async (where) => {
    const overflow = await page
      .locator('.coach, .coach-line, .coach-controls, .dialog.learn, .build-row')
      .evaluateAll((list) => list.filter((el) => el.scrollWidth > el.clientWidth + 2).map((el) => el.className))
    assert.deepEqual(overflow, [], where)
  }

  await go()
  await click(page.getByRole('button', { name: 'Guided builds', exact: true }))
  await total(0)
  const walks = [...builds, ...assemblyCourses]
  for (const [index, { title, steps }] of walks.entries()) {
    await click(row(title))
    for (const [i, task] of steps.entries()) {
      const coach = page.locator('.coach[data-task="' + task + '"]')
      const next = coach.locator('.coach-go')
      await coach.waitFor()
      if ((index === 0 && i === 1) || (isAssemblyStep(task) && i === 4)) {
        await click(coach.getByRole('button', { name: 'Pause tutorial' }))
        await go('builds')
        await total(index)
        assert.ok((await row(title).innerText()).includes('Resume step ' + (i + 1)))
        await click(row(title))
      }
      assert.ok(await next.isDisabled(), task)
      await fits(task)
      assert.equal(await coach.locator('.coach-action').count(), 0, task)
      if (task.startsWith('watch-')) await workWatchStep(page, task, mobile, process.argv[3])
      else if (task.startsWith('v8-')) await workV8Step(page, task, mobile)
      else await workBuildStep(page, task, mobile)
      const checked = page.locator('.coach[data-task="' + task + '"][data-checked=true]')
      await checked.waitFor()
      if (!mobile && i === 0) {
        await page.keyboard.press('Control+z')
        if (task === 'watch-outline') {
          // Undo clears the active drawing tool. Circle should restore the
          // two sketch targets without adding geometry or losing Redo.
          await click(page.locator('.toolbar [data-help-tool="Circle"]'))
          await page.locator('#guides [data-target="1"]').waitFor()
          await page.locator('#guides [data-target="2"]').waitFor()
        } else await page.locator('.coach[data-checked=false]').waitFor()
        assert.ok(await next.isDisabled(), task)
        await page.keyboard.press('Control+Shift+z')
        await checked.waitFor()
      }
      assert.equal((await next.innerText()).trim(), i === steps.length - 1 ? 'Finish' : 'Next')
      await fits(task + ' checked')
      await click(next)
    }
    await total(index + 1)
    assert.equal(await page.locator('.course-result strong').innerText(), title + ' · complete')
    await row(title).locator('.learn-done').waitFor()
    await fits(title)
    console.log(width, title, steps.length, 'steps passed')
  }

  // Only the controller should remain in an unfinished list after a fresh visit.
  await go('builds')
  await total(walks.length)
  await click(filter)
  assert.equal(await page.locator('.build-row').count(), courses.length - walks.length)
  await row('Desktop controller').waitFor()
  await click(filter)
  for (const { title } of walks) await row(title).locator('.learn-done').waitFor()
  for (const course of assemblyCourses) {
    await go(course.id)
    await page.locator('.coach[data-task="' + course.steps[0] + '"][data-checked=false]').waitFor()
    assert.ok(!new URL(page.url()).searchParams.has('tutorial'))
  }
  assert.deepEqual(errors, [])
  await page.close()
}

try {
  await check(1366, 900)
  await check(320, 660)
} finally {
  await browser.close()
}
