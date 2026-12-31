// node tests/learn-paths.mjs [production preview URL] [optional QA directory]
import { chromium } from 'playwright-core'
import { mkdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { courses } from '../src/courseCatalog.ts'
import { allTasks, chapters, practiceGroups } from '../src/curriculum.ts'
import { labKeys } from '../src/tutorialPart.ts'
import { checks } from '../src/lessonNotes.ts'
import { readLocal } from './watch-workflow.mjs'
const base = process.argv[2] || 'http://127.0.0.1:5281/'
const out = process.argv[3]
if (out) await mkdir(out, { recursive: true })
const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] })
try {
  const guides = await browser.newPage({ viewport: { width: 320, height: 660 } })
  for (const [slug, tasks] of [
    ['', allTasks],
    ...courses.map((c) => [c.id + '/', c.steps]),
    ['practice/', labKeys],
  ]) {
    await guides.goto(base + 'guides/' + slug)
    assert.deepEqual(await guides.locator('section').evaluateAll((nodes) => nodes.map((el) => el.id)), tasks)
    assert.equal(await guides.locator('section details').count(), tasks.length)
    assert.equal(
      await guides.locator('.chapter').count(),
      slug
        ? slug === 'practice/'
          ? practiceGroups.length
          : chapters(courses.find((c) => slug === c.id + '/')).length
        : 24,
    )
    assert.ok(
      await guides.evaluate(
        () =>
          document.documentElement.scrollWidth <= innerWidth + 1 &&
          Array.from(document.images).every((i) => i.naturalWidth > 0),
      ),
      slug + ' guide overflow or missing illustration',
    )
    if (out) {
      if (!slug) {
        // Relative links in print point to the deployed editor, never a developer machine.
        await guides
          .locator('a[href^="/"]')
          .evaluateAll((links) =>
            links.forEach(
              (a) => (a.href = new URL(a.getAttribute('href'), 'https://build.planetopart.com').href),
            ),
          )
        await guides.pdf({
          path: join(out, 'CAD-workbook.pdf'),
          format: 'Letter',
          printBackground: true,
          tagged: true,
          outline: true,
        })
        await guides.pdf({ path: join(out, 'CAD-workbook-A4.pdf'), format: 'A4', printBackground: true })
      } else if (['practice/', 'watch/'].includes(slug))
        await guides.screenshot({ path: join(out, slug.slice(0, -1) + '-print.png') })
    }
  }
  await guides.goto(base + 'guides/workshops/')
  assert.equal(await guides.locator('article.brief').count(), 7)
  assert.equal(await guides.locator('a[href^="/?demo="]').count(), 3)
  assert.equal(await guides.locator('a[href^="/?workshop="]').count(), 5)
  assert.ok(
    await guides.evaluate(
      () =>
        document.documentElement.scrollWidth <= innerWidth + 1 &&
        Array.from(document.images).every((i) => i.naturalWidth > 0),
    ),
  )
  if (out) {
    await guides
      .locator('a[href^="/"]')
      .evaluateAll((nodes) =>
        nodes.forEach((a) => (a.href = new URL(a.getAttribute('href'), 'https://build.planetopart.com').href)),
      )
    await guides.pdf({
      path: join(out, 'Design-workshops.pdf'),
      format: 'Letter',
      printBackground: true,
      tagged: true,
      outline: true,
    })
    await guides.pdf({
      path: join(out, 'Design-workshops-A4.pdf'),
      format: 'A4',
      printBackground: true,
      tagged: true,
      outline: true,
    })
  }
  await guides.close()
  console.log('All printable steps, illustrations and 320px page widths passed.')
  for (const width of [1366, 390, 320]) {
    const page = await browser.newPage({
      viewport: { width, height: width > 600 ? 900 : width === 320 ? 568 : 844 },
      hasTouch: width < 600,
    })
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    page.setDefaultTimeout(13000)
    const button = (name) => page.getByRole('button', { name, exact: true })
    const click = (locator) => (width > 600 ? locator.click() : locator.tap())
    const check = async (name) => {
      const over = await page
        .locator(
          '.dialog.learn,.course,.coach,.coach-pop,.project-chapters,.course-hero,.course-choices,.lesson-search,.lesson-matches,.lesson-thinking,.course-result',
        )
        .evaluateAll((nodes) => nodes.filter((n) => n.scrollWidth > n.clientWidth + 2).map((n) => n.className))
      assert.deepEqual(over, [], name)
      if (out) await page.screenshot({ path: join(out, name + '-' + width + '.png') })
    }
    await page.goto(base + '?tutorial=builds')
    await page.locator('.lesson-search').waitFor()
    const original = await readLocal(page)
    const query = page.getByRole('searchbox')
    await query.fill('crankpin')
    await check('find')
    assert.ok(
      (await page.locator('.lesson-matches button').first().innerText()).includes('Extrude the crankpin'),
    )
    await query.fill('nonexistent-tool')
    await page.getByText(/No matches/).waitFor()
    await click(button('Clear tutorial search'))
    const exportCsv = async () => {
      const pending = page.waitForEvent('download')
      await click(button('Progress CSV'))
      const data = await readFile(await (await pending).path(), 'utf8')
      assert.ok(!data.includes(original.id))
      const rows = data.trim().split('\r\n')
      assert.equal(rows.length, allTasks.length + 1)
      return rows.filter((r) => r.endsWith('"Complete"')).length
    }
    assert.equal(await exportCsv(), 0)
    for (const [i, id] of ['controller', 'watch', 'v8'].entries()) {
      const group = page.locator('.project-chapters').nth(i)
      await click(group.locator('summary'))
      await group.locator('.course-sections').scrollIntoViewIfNeeded()
      await check('chapters-' + id)
      assert.equal(
        await group.locator('.course-sections button').count(),
        chapters(courses.find((c) => c.id === id)).length,
      )
      if (i !== 2) await click(group.locator('summary'))
      else await click(group.locator('.course-sections button').last())
    }
    await page.locator('.coach[data-task="v8-port"][data-checked="false"]').waitFor()
    await click(button('Step hint'))
    const note = page.locator('.lesson-thinking')
    assert.equal((await note.locator('summary').innerText()).trim(), checks['v8-port'][1])
    await click(note.locator('summary'))
    await note.locator('p').waitFor()
    await check('why')
    assert.equal(await page.locator('.coach-pop .print-guide').getAttribute('href'), './guides/v8/#v8-port')
    await page.keyboard.press('Escape')
    await page.locator('.coach-pop').waitFor({ state: 'hidden' })
    await click(button('CAD home'))
    await click(button('Skill practice'))
    await query.fill('combine')
    await click(page.locator('.lesson-matches button').filter({ hasText: 'Combine overlapping' }))
    await click(page.locator('.toolbar [data-help-tool="Combine"]'))
    await click(button('Apply'))
    await click(page.locator('.coach-go:enabled'))
    await page.locator('.course-result').waitFor()
    assert.match(await page.locator('.course-result').innerText(), /Intersect/)
    await check('challenge')
    assert.equal(await exportCsv(), 1)
    assert.notEqual((await readLocal(page)).id, original.id)
    if (width === 1366) {
      await page.waitForFunction(() => !!navigator.serviceWorker.controller)
      await page.context().setOffline(true)
      for (const slug of ['', 'practice/', 'v8/', 'tray/', 'workshops/']) {
        await page.goto(base + 'guides/' + slug)
        await page.locator('h1').waitFor()
      }
      await page.goto(base + '?tutorial=tag')
      await page.locator('.coach[data-task="tag-start"]').waitFor()
    }
    assert.deepEqual(errors, [])
    await page.close()
    console.log(width, 'search, chapters, recall, CSV and follow-up challenge passed')
  }
} finally {
  await browser.close()
}
