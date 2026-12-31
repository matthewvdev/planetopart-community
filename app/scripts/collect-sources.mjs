import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'

// Downloading code is separate from building. No archive is executed or
// extracted here. A changed archive stops the process for manual review.
const kit = 'relink-kit'
const manifest = 'scripts/geometry-sources.json'
if (!existsSync(join(kit, 'editor.object'))) throw Error('Run npm run build:relink first.')
const sources = join(kit, 'sources')
mkdirSync(sources, { recursive: true })
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex')
const cache = process.env.PTP_SOURCE_CACHE
for (const { repository, revision, file, sha256 } of JSON.parse(readFileSync(manifest, 'utf8'))) {
  if (
    !/^[\w.-]+\/[\w.-]+$/.test(repository) ||
    !/^[a-f0-9]{40}$/.test(revision) ||
    !/^[\w.-]+\.tar\.gz$/.test(file) ||
    basename(file) !== file
  )
    throw Error('Invalid source manifest.')
  const dest = join(sources, file)
  let bytes
  if (existsSync(dest)) bytes = readFileSync(dest)
  else if (cache) bytes = readFileSync(join(cache, file))
  else {
    const url = 'https://codeload.github.com/' + repository + '/tar.gz/' + revision
    const res = await fetch(url, { signal: AbortSignal.timeout(180000) })
    if (!res.ok) throw Error('Source fetch failed for ' + repository + ' (' + res.status + ')')
    bytes = Buffer.from(await res.arrayBuffer())
  }
  if (digest(bytes) !== sha256) throw Error('Source archive changed. Review ' + file + ' before proceeding.')
  if (!existsSync(dest)) writeFileSync(dest, bytes, { flag: 'wx' })
  console.log('Verified ' + file)
}
copyFileSync(manifest, join(sources, 'sources.json'))
