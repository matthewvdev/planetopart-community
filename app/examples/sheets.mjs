import { expand, readDrawing } from '../src/model.ts'
import { initKernel, buildSolids } from '../src/kernel.ts'
import { allViews } from '../src/orthographic.ts'
import { makeSheet, sheetDefaults } from '../src/sheet.ts'
import { readFileSync, writeFileSync } from 'node:fs'
await initKernel()
for (const name of ['01-Overlap', '02-Angle-bracket', '03-Enclosure', '04-Guide', '05-Assembled']) {
  if (process.argv.length > 2 && !process.argv.slice(2).includes(name)) continue
  const base = 'examples/files/' + name
  const doc = readDrawing(JSON.parse(readFileSync(base + '.planetopart', 'utf8')))
  const views = allViews(buildSolids(expand(doc.features), doc.combines))
  const { page } = makeSheet(views, {
    ...sheetDefaults(doc.name),
    number: 'EC-' + name.slice(0, 2),
    note: 'Editable example',
  })
  writeFileSync(base + '.pdf', new Uint8Array(await page.pdf().arrayBuffer()))
  console.log(name, page.items.length, 'drawing elements')
}
