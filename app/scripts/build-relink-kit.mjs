import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { relink } from './relink.mjs'

const lib = 'node_modules/replicad-opencascadejs/dist/'
const dest = 'relink-kit/'
const html = readFileSync('link-object/index.html', 'utf8')
const data = readFileSync(lib + 'replicad_single.wasm').toString('base64')
const i = html.indexOf(data)
if (i < 0 || i !== html.lastIndexOf(data)) throw Error('Expected one copy of the solid kernel.')
const object = html.slice(0, i) + '__PTP_ENGINE_BYTES__' + html.slice(i + data.length)
mkdirSync(dest + 'library', { recursive: true })
for (const file of ['replicad_single.wasm', 'replicad_single.js'])
  copyFileSync(lib + file, dest + 'library/' + file)
copyFileSync('scripts/relink.mjs', dest + 'relink.mjs')
copyFileSync('../THIRD-PARTY.txt', dest + 'THIRD-PARTY.txt')
copyFileSync('../docs/relink.md', dest + 'README.md')
writeFileSync(dest + 'editor.object', object)
if (relink(object, dest + 'library').length < object.length) throw Error('Relink failed.')
console.log('Created app/relink-kit. Add the matching library source archives before distribution.')
