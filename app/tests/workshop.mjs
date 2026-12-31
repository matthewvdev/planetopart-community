// Pass the path to a fresh extraction of the portable review kit.
import { chromium, webkit, firefox } from 'playwright-core'
import { readFileSync, statSync } from 'node:fs'
import { resolve, join, sep } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
const root = resolve(process.argv[2])
const engine = process.argv[3] || 'chrome'
const digest = (path) => createHash('sha256').update(readFileSync(path)).digest('hex')
const files = JSON.parse(readFileSync(join(root, 'licenses/sources/sources.json')))
assert.deepEqual(files, JSON.parse(readFileSync('scripts/geometry-sources.json')))
for (const { file, sha256 } of files) assert.equal(digest(join(root, 'licenses/sources', file)), sha256)
const browser =
  engine === 'chrome'
    ? await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] })
    : await (engine === 'webkit' ? webkit : firefox).launch()
// WebKit's simulated offline flag rejects file: navigations too. Block all
// web requests and fail on any attempt while keeping the local disk available.
const context = await browser.newContext({
  offline: engine === 'chrome',
  viewport: { width: 1280, height: 820 },
})
await context.route(/^https?:/, (route) => route.abort('internetdisconnected'))
const problems = []
context.on('request', (r) => {
  if (/^https?:/.test(r.url())) problems.push('Remote request ' + r.url())
})
context.on('page', (p) => p.on('pageerror', (e) => problems.push(e.message)))
const shot = async (page, name) => {
  if (process.env.PTP_GUIDE_DIR)
    await page.screenshot({ path: join(process.env.PTP_GUIDE_DIR, engine + '-' + name + '.png') })
}
const verify = async (page) => {
  const local = await page.evaluate(() =>
    [...document.querySelectorAll('a[href],img[src]')].map((el) => el.href || el.src),
  )
  for (const link of local) {
    const url = new URL(link)
    assert.equal(url.protocol, 'file:')
    const file = fileURLToPath(url)
    assert.ok(file.startsWith(root + sep))
    assert.ok(statSync(file).size)
  }
  assert.ok(await page.evaluate(() => [...document.images].every((i) => i.complete && i.naturalWidth > 0)))
  for (const width of [320, 390, 1280]) {
    await page.setViewportSize({ width, height: 820 })
    assert.ok(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
      'Overflow at ' + width,
    )
  }
  return local.length
}
try {
  const home = await context.newPage()
  await home.goto(pathToFileURL(join(root, 'Start here.html')).href)
  const links = await verify(home)
  await shot(home, 'start')
  if (await home.locator('a[href$="#builder"]').count()) {
    for (const [hash, title] of [
      ...((await home.locator('a[href$="#gears"]').count())
        ? [
            ['gears', 'Part builder'],
            ['hardware', 'Part builder'],
          ]
        : []),
      ['builder', 'Part builder'],
      ['chamfer', 'What does this do?'],
    ]) {
      const opening = context.waitForEvent('page')
      await home.locator('a[href$="#' + hash + '"]').click()
      const preview = await opening
      await preview.getByRole('dialog', { name: title, exact: true }).waitFor()
      if (hash === 'chamfer') await preview.getByRole('heading', { name: 'Chamfer', exact: true }).waitFor()
      else if (hash === 'hardware') {
        await preview.getByRole('button', { name: 'Insert hardware' }).waitFor()
        assert.equal(await preview.getByLabel('Hardware size').inputValue(), '8')
        assert.equal(await preview.getByLabel('Locations', { exact: true }).inputValue(), '-1')
      } else {
        await preview.getByRole('button', { name: 'Create design', exact: true }).waitFor()
        if (hash === 'gears') assert.equal(await preview.getByLabel('Driver teeth').inputValue(), '20')
      }
      await preview.close()
    }
  }
  const opened = context.waitForEvent('page')
  await home
    .getByRole('link', { name: /Open PlaneToPart/ })
    .first()
    .click()
  const app = await opened
  await app.locator('.arrow').waitFor()
  if (await home.locator('a[href$="#builder"]').count()) {
    if (await home.locator('a[href$="#gears"]').count()) {
      for (const [project, save, input, value] of [
        ['Gear stand', 'Update gears', 'Driven teeth', '40'],
        ['Bolted mount', 'Update hardware', 'Shank length', '16'],
      ]) {
        await app.getByRole('button', { name: 'Project menu', exact: true }).click()
        const choose = app.waitForEvent('filechooser')
        await app.getByRole('button', { name: 'Open file', exact: true }).click()
        await (await choose).setFiles(join(root, 'Examples', project + '.planetopart'))
        await app
          .locator('header .doc strong')
          .filter({ hasText: project === 'Gear stand' ? /Gear stand/ : /M8 hardware/ })
          .waitFor()
        await app.getByRole('button', { name: 'Part builder', exact: true }).click()
        const dialog = app.getByRole('dialog', { name: 'Part builder', exact: true })
        await dialog.getByRole('button', { name: save }).waitFor()
        const field = dialog.getByLabel(input, { exact: true })
        assert.equal(await field.inputValue(), value)
        if (input === 'Driven teeth') {
          await field.fill('36')
          await dialog.getByText(/existing shaft stays/).waitFor()
        }
        await dialog.getByRole('button', { name: 'Cancel' }).click()
      }
    }
    for (const [name, input, number] of [
      ['Parts tray', 'Slot 1', '64'],
      ['Round caddy', 'Angle 1', '55'],
    ]) {
      await app.getByRole('button', { name: 'Project menu', exact: true }).click()
      const chosen = app.waitForEvent('filechooser')
      await app.getByRole('button', { name: 'Open file', exact: true }).click()
      await (await chosen).setFiles(join(root, 'Examples', name + '.planetopart'))
      await app.locator('header .doc strong').filter({ hasText: name }).waitFor()
      await app.getByRole('button', { name: 'Part builder', exact: true }).click()
      const panel = app.getByRole('dialog', { name: 'Part builder', exact: true })
      await panel.getByRole('button', { name: 'Update bin' }).waitFor()
      assert.equal(await panel.getByLabel(input, { exact: true }).inputValue(), number)
      await panel.getByRole('button', { name: 'Cancel' }).click()
    }
    const height = app.getByLabel('Height', { exact: true })
    await height.fill('36')
    await height.press('Enter')
    await app.getByRole('button', { name: 'Part builder', exact: true }).click()
    const panel = app.getByRole('dialog', { name: 'Part builder', exact: true })
    await panel.getByText(/manual edits/).waitFor()
    assert.equal(await panel.getByRole('button', { name: 'Update bin' }).count(), 0)
    await panel.getByRole('button', { name: 'Cancel' }).click()
    assert.equal(await height.inputValue(), '36')
  }
  await app.getByTitle('Help and shortcuts').click()
  const credit = app.getByRole('region', { name: 'Open CASCADE Technology' })
  assert.match(await credit.innerText(), /8\.0\.1/)
  await credit.getByText('Software and font licenses').click()
  assert.match(await credit.locator('pre').innerText(), /LESSER GENERAL PUBLIC LICENSE/i)
  const popup = context.waitForEvent('page')
  await credit.getByRole('link').click()
  const page = await popup
  await page.waitForLoadState('load')
  assert.equal(fileURLToPath(page.url()), join(root, 'licenses/index.html'))
  assert.equal(await page.locator('a[href$=".tar.gz"]').count(), files.length)
  const references = await verify(page)
  await shot(page, 'sources')
  assert.deepEqual(problems, [])
  console.log(
    'PASS',
    engine,
    'offline launch,',
    links + references,
    'local links and images,',
    files.length,
    'archive checksums, credits and phone widths',
  )
} finally {
  await browser.close()
}
