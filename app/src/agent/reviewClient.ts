import type { PairStudy, PairSettings } from '../review/pairStudy'
import type { StagePreview } from './buildSteps'
import type { Study } from '../review/study'
import type { Variable } from '../variables'
import type { VariableResult } from './variableRevision'
import type { AssemblyPreview } from '../sculpt/assembly'
import type { Drawing, Feature } from '../model'
import { reviewStarter } from './reviewStart'
import type { Job } from './reviewWorker'
import type { Snapshot } from '../review/snapshot'
import ReviewWorker from './reviewWorker.ts?worker&inline'
import solid from 'manifold-3d/manifold.wasm?url'
import cad from 'replicad-opencascadejs/wasm?url'
import type { Review } from './review'
import type { Recipe } from './recipe'
import { lessonSurface } from './lessonLoft.ts'

const asset = (path: string) => (path.startsWith('data:') ? path : new URL(path, document.baseURI).href)

// Complete module initialization before sending the first document. Lofts
// and exact clearance checks need both engines.
const create = () => new ReviewWorker({ name: 'PlaneToPart · Draft review' })
const basic = reviewStarter(create, () => ({ solid: asset(solid), cad: '' }))
const precise = reviewStarter(create, () => ({ solid: asset(solid), cad: asset(cad) }))

export function previewScene(sceneFile: File, signal: AbortSignal) {
  return run<import('../exchange/scene').ScenePreview>({ sceneFile }, signal)
}
export async function prepareReview(model: Recipe, signal: AbortSignal) {
  signal.throwIfAborted()
  // Fall back to the exact kernel if this optional resource is unavailable.
  const lesson = await lessonSurface(model).catch(() => undefined)
  return run<Review>({ model, lesson }, signal)
}
export function previewVariables(drawing: Drawing, formulas: Variable[], signal: AbortSignal) {
  return run<VariableResult>({ drawing, formulas }, signal)
}
export function measurePrevious(compare: Blob | Drawing, signal: AbortSignal) {
  return run<Snapshot>({ compare }, signal)
}
export function previewSculpt(sculpt: Drawing, edited: Feature, excluded: Set<string>, signal: AbortSignal) {
  return run<AssemblyPreview>({ sculpt, edited, excluded }, signal)
}
export function previewFeature(walk: Drawing, index: number, signal: AbortSignal) {
  return run<StagePreview>({ walk, index }, signal)
}
export function compareValues(study: Drawing, name: string, raw: string, signal: AbortSignal) {
  return run<Study>({ study, name, raw }, signal)
}
export function checkOptionFits(
  fitOptions: Drawing,
  comparison: Study,
  pair: PairSettings,
  signal: AbortSignal,
  progress: (index: number) => void,
) {
  return run<PairStudy>({ fitOptions, comparison, pair }, signal, progress)
}
// Isolate each geometry job from the drawing, other reviews and undo.
async function run<T>(job: Job, signal: AbortSignal, progress?: (index: number) => void) {
  const start =
    'fitOptions' in job || ('model' in job && !job.lesson && job.model.features.some((f) => f.shape === 'loft'))
      ? precise
      : basic
  const worker = await start(signal)
  return new Promise<T>((resolve, reject) => {
    if (signal.aborted) {
      worker.terminate()
      reject(signal.reason)
      return
    }
    const timeout = window.setTimeout(
      () => stop('This preview took too long. Try fewer alternatives or a smaller assembly.'),
      45000,
    )
    const abort = () => stop('Review cancelled.')
    function dispose() {
      signal.removeEventListener('abort', abort)
      window.clearTimeout(timeout)
      worker.terminate()
    }
    function stop(text: string) {
      dispose()
      reject(Error(text))
    }
    worker.onmessage = ({ data }) => {
      if (progress && Number.isInteger(data.measuring)) return progress(data.measuring)
      if (!data.review) return stop(data.error || 'Check the model dimensions.')
      dispose()
      resolve(data.review)
    }
    worker.onerror = (e) => {
      e.preventDefault()
      stop('Could not load the model preview. Reopen the editor and try again.')
    }
    worker.onmessageerror = () => stop('The preview could not be read.')
    signal.addEventListener('abort', abort, { once: true })
    try {
      worker.postMessage(job)
    } catch {
      stop('Could not start this preview.')
    }
  })
}
