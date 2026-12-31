// Capture the example tiles from the actual editor after building standalone.
import { chromium } from 'playwright-core'
import { pathToFileURL } from 'node:url'
const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] })
try {
  const page = await browser.newPage({ viewport: { width: 1240, height: 820 }, deviceScaleFactor: 0.65 })
  await page.goto(pathToFileURL('standalone/index.html').href+'#editor')
  await page.locator('.arrow').waitFor()
  await page.keyboard.press('Escape')
  const artwork = {
    '06-Flange': 'Flange and washer',
    '07-Indexed': 'Indexed bearing',
    '09-Plate': 'Mounting plate',
  }
  for (const id of [
    '00-Bearing',
    '01-Overlap',
    '02-Angle-bracket',
    '03-Enclosure',
    '04-Guide',
    '05-Assembled',
    '06-Flange',
    '07-Indexed',
    '08-Controller',
    '09-Plate',
    '10-V8',
  ]) {
    if (process.argv.length > 2 && !process.argv.slice(2).includes(id)) continue
    if (id !== '00-Bearing') {
      await page.getByLabel('Project menu', { exact: true }).click()
      const pending = page.waitForEvent('filechooser')
      await page.getByRole('button', { name: 'Open file', exact: true }).click()
      await (
        await pending
      ).setFiles(
        artwork[id]
          ? 'examples/artwork/' + artwork[id] + '.planetopart'
          : 'examples/files/' + id + '.planetopart',
      )
      await page.getByRole('dialog').waitFor({ state: 'hidden' })
      await page.waitForTimeout(500)
    }
    if (id === '09-Plate') await page.keyboard.press('Escape')
    await page.keyboard.press('f')
    await page.waitForTimeout(700)
    if (id === '07-Indexed') {
      await page.mouse.move(590, 311)
      for (const d of [-250, -250, -50]) {
        await page.mouse.wheel(0, d)
        await page.waitForTimeout(240)
      }
      await page.mouse.move(20, 20)
      await page.waitForTimeout(460)
    }
    await page.screenshot({
      path: 'examples/cards/' + id + '.jpg',
      quality: 93,
      style: '.triad,.view-control{visibility:hidden!important}',
      clip: id === '10-V8' ? { x: 268, y: 226, width: 566, height: 439 } : { x: 141, y: 132, width: 742, height: 576 },
    })
  }
} finally {
  await browser.close()
}
