// This file also runs by itself beside editor.object in the offline kit.
// Never open a build containing JavaScript or WASM from an untrusted source.
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))

function insert(text, marker, value) {
  const start = text.indexOf(marker)
  if (start < 0 || start !== text.lastIndexOf(marker)) throw Error('Expected exactly one ' + marker)
  return text.slice(0, start) + value + text.slice(start + marker.length)
}

// Accept the self-contained, single-threaded Emscripten ES module ABI. The
// browser loader passes the WASM location explicitly in both execution contexts.
function factory(source) {
  const match = source.match(/\bexport\s+default\s+([A-Za-z_$][\w$]*)\s*;?\s*$/)
  if (!match) throw Error('Expected a module ending with export default <factory>.')
  const body = source.slice(0, match.index).replaceAll('import.meta.url', 'globalThis.location.href')
  if (/<\/script\b/i.test(body)) throw Error('Escape HTML script end tags in the generated module.')
  return '(()=>{\n' + body + '\nreturn ' + match[1] + '\n})()'
}

export function relink(object, library) {
  const js = readFileSync(join(library, 'replicad_single.js'), 'utf8')
  const wasm = readFileSync(join(library, 'replicad_single.wasm'))
  if (!WebAssembly.validate(wasm)) throw Error('Expected a compatible WebAssembly module.')
  const init = factory(js)
  // The worker is a string within the built page. Escape either quote style
  // and template delimiters without evaluating any supplied library code.
  const worker = JSON.stringify(init)
    .slice(1, -1)
    .replaceAll("'", '\\x27')
    .replaceAll(String.fromCharCode(96), '\\x60')
    .replaceAll('$', '\\x24')
  let page = insert(object, '__PTP_MAIN_FACTORY__', init)
  // Both geometry workbenches (edge finishing and draft review) run in
  // their own inline worker. Accept the previous single-worker kit too.
  const pieces = page.split('__PTP_WORKER_FACTORY__')
  if (pieces.length !== 2 && pieces.length !== 3) throw Error('Expected one or two worker factories.')
  page = pieces.join(worker)
  return insert(page, '__PTP_ENGINE_BYTES__', wasm.toString('base64'))
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const library = process.argv[2] || join(here, 'library')
  const output = process.argv[3] || 'PlaneToPart-relinked.html'
  const object = readFileSync(join(here, 'editor.object'), 'utf8')
  const page = relink(object, library)
  writeFileSync(output, page, { flag: 'wx' })
  console.log('Created ' + output)
}
