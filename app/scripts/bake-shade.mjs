// Refresh the *initial* lamp preview from the same OpenCascade loft used for edits.
// Kept separate from the MCP recipe. Agent input never supplies cached coordinates.
import { writeFile } from 'node:fs/promises'
import { deflateRawSync } from 'node:zlib'
import { compileRecipe } from '../src/agent/recipe.ts'
import { starters } from '../src/agent/templates.ts'
import { loftGeometry } from '../src/step.ts'
const spec = compileRecipe(starters.find((s) => s.id === 'lamp').model).lofts.get('shade')
const vertices = await loftGeometry(spec)
if (!vertices.length || vertices.length % 9 || !vertices.every(Number.isFinite))
  throw Error('Invalid workshop loft.')
const data = { spec, count: vertices.length, buffer: deflateRawSync(vertices, { level: 9 }).toString('base64') }
await writeFile(new URL('../src/studio/starters/lamp-loft.json', import.meta.url), JSON.stringify(data) + '\n')
console.log('Cached', vertices.length / 9, 'triangles from the six original profiles.')
