// Check each guided checkpoint in its own practice copy. This also catches
// missing targets on a direct launch, where no earlier selection is retained.
import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import { courses } from '../src/courseCatalog.ts'
import { labKeys } from '../src/tutorialPart.ts'
import { join } from 'node:path'

const url = new URL(process.argv[2] || 'http://127.0.0.1:5580/')
const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] })
const failed = []
async function check(width, height) {
  const mobile = width < 600
  const page = await browser.newPage({ viewport: { width, height }, hasTouch: mobile, isMobile: mobile })
  page.setDefaultTimeout(4500)
  const click = (el) => (mobile ? el.tap() : el.click())
  const coach = page.locator('.coach')
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const allowed = [
    'Tutorial steps',
    'Step hint',
    'Minimize tutorial',
    'Pause tutorial',
    'Previous instruction',
    'Next',
    'Finish',
    'Close tutorial details',
    'Hide guide arrows',
    'Show guide arrows',
    'Restart in a copy',
    'Skip with example',
    'Report a bug or suggestion',
  ]
  let count = 0
  for (const steps of [...courses.map((c) => c.steps), labKeys]) {
    let direct = true
    for (const [i, task] of steps.entries()) {
      if (process.env.ONLY && !new RegExp(process.env.ONLY).test(task)) continue
      try {
        if (direct) {
          url.searchParams.set('tutorial', task)
          await page.goto(url.href, { timeout: 30000 })
          direct = false
        } else {
          await click(coach.getByRole('button', { name: 'Tutorial steps' }))
          await click(coach.locator('.coach-index button').nth(i))
        }
        await page.locator('.coach[data-task="' + task + '"]').waitFor()
        assert.equal(await coach.getAttribute('data-checked'), 'false', 'Checkpoint is already complete')
        assert.ok(await coach.locator('.coach-go').isDisabled())
        assert.ok((await coach.locator('.coach-copy [aria-live]').textContent()).trim())
        const pointer = page.locator('.lesson-anchor[data-aim]:visible')
        await pointer.waitFor({ timeout: 2000 })
        const target = await pointer.getAttribute('data-aim')
        assert.doesNotMatch(target, /coach|Step hint|Tutorial steps|^=Undo$/)
        if (
          process.argv[3] &&
          ['tag-corners', 'tag-hole', 'watch-outline', 'v8-pin', 'route', 'text'].includes(task)
        )
          await page.screenshot({ path: join(process.argv[3], task + '-' + width + '.png') })
        await click(coach.getByRole('button', { name: 'Step hint' }))
        const controls = await coach
          .locator('button')
          .evaluateAll((items) => items.map((el) => (el.ariaLabel || el.textContent).trim()))
        assert.deepEqual(
          controls.filter((c) => !allowed.includes(c)),
          [],
        )
        await click(coach.getByRole('button', { name: 'Close tutorial details' }))
        assert.ok(await coach.locator('.coach-go').isDisabled())
        count++
      } catch (e) {
        const why = await coach
          .locator('.coach-copy')
          .innerText({ timeout: 200 })
          .catch(() => 'No lesson')
        failed.push([width, task, why, e.message.split('\n')[0], errors.at(-1)])
        console.error(failed.at(-1))
        if (process.argv[3])
          await page
            .screenshot({ path: join(process.argv[3], 'missing-' + task + '-' + width + '.png') })
            .catch(() => {})
        direct = true
      }
    }
    console.log(width, steps[0], count, 'passed')
  }
  await page.close()
  if (errors.length) failed.push(errors.slice(0, 4))
}
try {
  await Promise.all([check(1366, 900), check(320, 660)])
  assert.deepEqual(failed, [])
} finally {
  await browser.close()
}
