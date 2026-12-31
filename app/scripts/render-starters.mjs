// Rebuild the setup and teaching illustrations from the same native bodies as the preview.
import { mkdirSync, writeFileSync } from 'node:fs'
import { initKernel } from '../src/kernel.ts'
import { reviewRecipe } from '../src/agent/review.ts'
import { starters } from '../src/agent/templates.ts'
import { picture } from './sample-models.mjs'
const folder = 'src/studio/starters/'
mkdirSync(folder, { recursive: true })
await initKernel()
for (const { id, model } of starters) {
  const data = await reviewRecipe(model)
  writeFileSync(
    folder + id + '.png',
    picture(data, {
      angle: id === 'pebble' ? 20 : 32,
      tilt: id === 'lamp' ? 20 : id === 'tray' ? 38 : id === 'flange' ? 44 : 33,
    }),
  )
  if (id === 'dial' || id === 'pebble')
    writeFileSync(folder + id + '-apart.png', picture(data, { apart: id, tilt: 28, width: 820, height: 820 }))
}
