import { readRecipeFile } from './agent/transfer'
import { libraryId } from './libraryId.ts'
import { ArtworkPanel } from './ArtworkPanel'
import { processArtwork } from './artworkClient'
import { PICTURE_FILES, isPicture } from './pictureFile'
import { lazy, Suspense, useState } from 'react'
import { FileInput, Layers, Target, TriangleAlert } from 'lucide-react'
import { readSTEP } from './edgeClient.ts'
import { ed } from './store.ts'
import { openFiles, appendDrawing } from './files.ts'
import { dxfReport } from './dxfBlocks.ts'
import { projectBlob } from './projectIO.ts'
import type { Drawing } from './model.ts'

const key = libraryId + '.import.v1'
type Settings = { keepPosition: boolean; separate: boolean }
let options: Settings = { keepPosition: true, separate: true }
try {
  const saved = JSON.parse(localStorage.getItem(key) || '{}')
  options = { keepPosition: saved.keepPosition !== false, separate: saved.separate !== false }
} catch {}
export function ImportSettings() {
  const [value, set] = useState(options)
  const save = () => {
    options = value
    try {
      localStorage.setItem(key, JSON.stringify(value))
    } catch {}
  }
  const toggle = (k: keyof Settings, on: string, off: string) => (
    <div className="tabs">
      {[on, off].map((label, i) => (
        <button
          key={label}
          className={value[k] === !i ? 'on' : ''}
          aria-pressed={value[k] === !i}
          onClick={() => set({ ...value, [k]: !i })}
        >
          {label}
        </button>
      ))}
    </div>
  )
  return (
    <>
      <h4 className="import-label">
        <Target size={16} />
        STEP, STL and GLB placement
      </h4>
      {toggle('keepPosition', 'File coordinates', 'Center on grid')}
      <p>
        {value.keepPosition
          ? 'Keep the original X, Y and Z positions. Choose this for parts that already fit together.'
          : 'Move the imported set to the middle of the grid with its lowest point at Z = 0.'}
      </p>
      <h4 className="import-label">
        <Layers size={16} />
        Solids in a STEP file
      </h4>
      {toggle('separate', 'Individual bodies', 'Group as one')}
      <p>
        {value.separate
          ? 'Each solid becomes an item you can edit, move and export independently.'
          : 'Keep all solids from each file together as a single item.'}
      </p>
      <p>
        Open one GLB to choose its mesh bodies and scale. Select several STEP or STL files at once to import an
        assembly. Settings stay on this device.
      </p>
      <div className="pair">
        <button
          className="soft"
          onClick={() => {
            save()
            importFile()
          }}
        >
          Open file
        </button>
        <button
          className="soft"
          onClick={() => {
            save()
            importFile(true)
          }}
        >
          Insert into design
        </button>
      </div>
      <button
        className="primary wide"
        onClick={() => {
          save()
          ed.show(null)
        }}
      >
        Save settings
      </button>
    </>
  )
}
function complete(doc: Drawing, insert: boolean, summary?: string) {
  if (insert) {
    const merged = appendDrawing(ed.doc, doc)
    if (doc.features.some((f) => f.mesh)) projectBlob({ ...ed.doc, ...merged })
    ed.use('select')
    ed.update(merged)
    ed.stage?.fit()
  } else {
    if (doc.features.some((f) => f.mesh)) projectBlob(doc)
    ed.open(doc)
  }
  if (summary) {
    ed.stage?.orient('top')
    ed.toast(summary)
  } else if (doc.features.some((f) => f.mesh?.resolution))
    ed.toast('Lightweight preview · Original STEP surfaces retained.')
  else if (doc.features.length > 1 && doc.features.every((f) => f.mesh))
    ed.toast(doc.features.length + ' bodies imported')
}
const SceneImport = lazy(() => import('./exchange/SceneImport'))
export function ReviewScene() {
  return ed.sceneImport ? (
    <Suspense fallback={<p role="status">Opening mesh preview…</p>}>
      <SceneImport {...ed.sceneImport} accept={complete} close={() => ed.closePanel()} />
    </Suspense>
  ) : null
}
export function ReviewArt() {
  return ed.artworkReview ? <ArtworkPanel review={ed.artworkReview} accept={complete} /> : null
}
export function ImportReview() {
  const review = ed.importReview
  const [error, setError] = useState('')
  if (!review) return null
  const { skipped, summary, doc, insert, approximated } = review
  const n = Array.from(skipped.values()).reduce((a, b) => a + b, 0)
  return (
    <>
      <h4 className="import-label">
        <FileInput size={16} />
        {doc.name}
      </h4>
      <p>{summary}</p>
      {!!n && (
        <>
          <h4 className="import-label warning">
            <TriangleAlert size={17} />
            {n} {n === 1 ? 'item' : 'items'} skipped
          </h4>
          <div className="skipped-list">
            {[...skipped].map(([name, count]) => (
              <div className="row" key={name}>
                <span>{name}</span>
                <strong>{count}</strong>
              </div>
            ))}
          </div>
        </>
      )}
      {!!approximated && (
        <p>
          {approximated} {approximated === 1 ? 'curve uses' : 'curves use'} a polygon approximation.
        </p>
      )}
      <p>Check the outlines and holes before extruding. Cancel to keep your current project unchanged.</p>
      {error && <p className="error">{error}</p>}
      <div className="pair">
        <button className="soft" onClick={() => ed.closePanel()}>
          Cancel
        </button>
        <button
          className="primary"
          onClick={() => {
            try {
              complete(doc, insert, summary)
              ed.show(null)
            } catch (e) {
              setError((e as Error).message)
            }
          }}
        >
          Import geometry
        </button>
      </div>
    </>
  )
}
export function importFile(insert = false, pictureOnly = false) {
  const input = document.createElement('input')
  input.type = 'file'
  input.multiple = !pictureOnly
  const pictures = PICTURE_FILES.map((k) => '.' + k).join() + ',image/png,image/jpeg,image/webp,image/gif'
  input.accept = pictureOnly
    ? pictures
    : '.planetopart,.easycad,.json,application/json,.dxf,.svg,.step,.stp,.stl,.glb,model/gltf-binary,' +
      pictures
  input.onchange = () => {
    const files = Array.from(input.files || [])
    if (pictureOnly && files.length && !isPicture(files[0].name))
      return ed.toast('Choose a PNG, JPG, WebP or GIF picture.')
    void receiveFiles(files, insert)
  }
  input.click()
}
export async function receiveFiles(files: File[], insert = false) {
  if (!files.length) return
  if (files.length > 1 && files.some((f) => isPicture(f.name))) {
    ed.toast('Trace one picture at a time to check the size.')
    return
  }
  const job = new AbortController()
  ed.importStatus = 'Reading the model…'
  ed.show('loading')
  if (ed.panel !== 'loading') return
  const unwatch = ed.watch(() => {
    if (ed.panel !== 'loading') job.abort()
  })
  const dxf = dxfReport()
  const status = (text: string) => {
    job.signal.throwIfAborted()
    ed.importStatus = text
    ed.notify()
  }
  try {
    if (files.some((file) => /\.glb$/i.test(file.name))) {
      if (files.length !== 1) throw Error('Open one GLB at a time to check the parts and scale.')
      status('Checking GLB bodies and sculpt layers…')
      const { previewScene } = await import('./agent/reviewClient')
      const scene = await previewScene(files[0], job.signal)
      if (ed.panel !== 'loading' || job.signal.aborted) return
      unwatch()
      ed.sceneImport = { scene, insert, keepPosition: options.keepPosition }
      ed.show('sceneImport')
      return
    }
    if (files.length === 1 && /\.json$/i.test(files[0].name)) {
      const file = files[0]
      let draft = /\.draft\.json$/i.test(file.name)
      if (!draft && file.size <= 256 * 1024) {
        // Older .json projects already have features and must keep opening as
        // projects. Only dispatch an explicit model envelope or a recipe shape.
        const data = await file
          .text()
          .then((text) => JSON.parse(text))
          .catch(() => null)
        draft = !!(
          data?.model?.features ||
          ['box', 'cylinder', 'profile', 'hole', 'loft', 'form'].includes(data?.features?.[0]?.shape)
        )
      }
      if (draft) {
        const recipe = await readRecipeFile(file)
        if (job.signal.aborted || ed.panel !== 'loading') return
        unwatch()
        ed.draftText = JSON.stringify(recipe)
        ed.draftStarter = undefined
        ed.show('agent')
        return
      }
    }
    if (files.length === 1 && (/\.svg$/i.test(files[0].name) || isPicture(files[0].name))) {
      status(isPicture(files[0].name) ? 'Tracing the picture…' : 'Reading outlines and colors…')
      const preview = await processArtwork(files[0], job.signal)
      if (job.signal.aborted || ed.panel !== 'loading') return
      unwatch()
      ed.artworkReview = { file: files[0], preview, insert }
      ed.show('artwork')
      return
    }
    const doc = await openFiles(
      files,
      { ...options, dxf },
      (blob) => readSTEP(blob, job.signal, status),
      status,
    )
    if (ed.panel !== 'loading' || job.signal.aborted) return
    unwatch()
    if (files.length === 1 && /\.dxf$/i.test(files[0].name)) {
      const summary =
        doc.features.length +
        ' closed profiles' +
        (doc.paths?.length ? ' · ' + doc.paths.length + ' paths' : '') +
        (dxf.references ? ' · ' + dxf.references + ' block placements' : '')
      if (dxf.skipped.size || dxf.approximated) {
        ed.importReview = { doc, insert, summary, skipped: dxf.skipped, approximated: dxf.approximated }
        ed.show('importReview')
        return
      }
      complete(doc, insert, summary + ' imported')
    } else complete(doc, insert)
  } catch (e) {
    if (job.signal.aborted) return
    console.warn(e)
    ed.closePanel()
    ed.toast(e instanceof Error ? e.message.slice(0, 150) : 'Could not read this file.')
  } finally {
    unwatch()
  }
}
