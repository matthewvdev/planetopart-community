import type { ProfilePick, FaceProfile } from './faceProfile.ts'
import type { Report } from './interference.ts'
import { packSolids, withoutDisplay, type ExportTask, type PrintQuality } from './solidExchange.ts'
import type { FaceOperation } from './faceOperation.ts'
import WorkerFactory from './edgeWorker.ts?worker&inline'
import wasm from 'replicad-opencascadejs/wasm?url'
import { encodeBytes, solidHistory, place, type EdgeRequest } from './edgeFinish.ts'
import type { EdgeModel } from './edgeFinish.ts'
import type { Drawing, EdgeFinish, Feature, Combine } from './model.ts'

type Reply = {
  edges: EdgeModel['edges']
  bytes: ArrayBuffer
  positions: Float32Array
  bounds?: number[]
  error?: string
}
export type EdgeEngine = {
  edges: EdgeModel['edges']
  data: string
  positions?: Float32Array
  bounds?: number[]
  finish: (spec: EdgeFinish | FaceOperation) => Promise<Float32Array>
  dispose: () => void
}
let idle: Worker | undefined
let idleTimer = 0
let workerBlocked = false
// Loading a large WebAssembly module is distinct from starting a document
// job. Some engines can crash if a worker is killed during startup. A user
// cancelling here drops their request immediately. Once loaded, the worker
// remains available for the next operation, with no document data sent.
let warming: Promise<void> | undefined
function startWorker() {
  return new Promise<void>((resolve, reject) => {
    const w = new WorkerFactory({ name: 'PlaneToPart · Solid modeling' })
    function fail() {
      window.clearTimeout(timer)
      w.terminate()
      reject(new UnsupportedWorker())
    }
    const timer = window.setTimeout(fail, 120000)
    w.onerror = (e) => {
      e.preventDefault()
      fail()
    }
    w.onmessageerror = fail
    w.onmessage = ({ data }) => {
      if (!data.ready) return fail()
      window.clearTimeout(timer)
      w.onmessageerror = null
      release(w)
      resolve()
    }
    try {
      const asset = wasm.startsWith('data:') ? wasm : new URL(wasm, document.baseURI).href
      w.postMessage({ type: 'init', wasm: asset })
    } catch {
      fail()
    }
  })
}
async function take(signal: AbortSignal): Promise<Worker> {
  signal.throwIfAborted()
  while (!idle) {
    try {
      const ready = (warming ??= startWorker().finally(() => {
        warming = undefined
      }))
      await new Promise<void>((resolve, reject) => {
        const cancel = () => reject(signal.reason)
        signal.addEventListener('abort', cancel, { once: true })
        ready.then(resolve, reject).finally(() => signal.removeEventListener('abort', cancel))
      })
    } catch {
      signal.throwIfAborted()
      throw new UnsupportedWorker()
    }
    signal.throwIfAborted()
  }
  window.clearTimeout(idleTimer)
  const worker = idle
  idle = undefined
  return worker
}
function release(worker: Worker) {
  idle?.terminate()
  window.clearTimeout(idleTimer)
  idle = worker
  worker.onmessage = worker.onerror = null
  idleTimer = window.setTimeout(() => {
    idle?.terminate()
    idle = undefined
  }, 45000)
}
export async function prepareEdges(
  doc: Drawing,
  root: Feature,
  signal: AbortSignal,
  options: { faceOnly?: boolean; existing?: Feature; includePreview?: boolean; replaceRim?: boolean } = {},
  progress?: (stage: string) => void,
): Promise<EdgeEngine> {
  const { features, steps } = solidHistory(doc, root, options.replaceRim)
  if (!options.existing && doc.features.length >= 500) throw Error('This project already has 500 items.')
  if (!options.existing && features.some((f) => !f.hidden && f.mesh && !f.loft && !f.sweep && !f.sourceSTEP))
    throw Error('This edge is measurable. Use a STEP solid or a PlaneToPart sketch to apply a finish.')
  if (signal.aborted) throw Error('Selection changed.')
  const cancel = () => {
    throw Error('Selection changed.')
  }
  let worker: Worker | undefined,
    rejectPending: ((e: Error) => void) | undefined,
    disposed = false
  function stop() {
    disposed = true
    worker?.terminate()
    worker = undefined
    rejectPending?.(Error('Selection changed.'))
  }
  signal.addEventListener('abort', stop, { once: true })
  function send(data: unknown) {
    const w = worker
    if (!w || disposed) return Promise.reject(Error('Select the edge again.'))
    return new Promise<Reply>((resolve, reject) => {
      const finish = (err?: Error, r?: Reply) => {
        window.clearTimeout(timer)
        rejectPending = undefined
        w.onmessage = w.onerror = null
        if (err) reject(err)
        else resolve(r!)
      }
      // On large parts, writing the source, reading it back, and building
      // the edge table are independent steps. Only time out a stalled step.
      const opening = (data as { type?: string }).type === 'open'
      const timeout = () => {
        finish(
          Error(
            opening
              ? 'Could not prepare this solid in time. Try isolating one body.'
              : 'This operation is taking too long. Try fewer edges.',
          ),
        )
        stop()
      }
      let timer = window.setTimeout(timeout, opening ? 90000 : 30000)
      const advance = (stage: string) => {
        if (disposed || !opening) return
        window.clearTimeout(timer)
        timer = window.setTimeout(timeout, 90000)
        progress?.(stage)
      }
      rejectPending = finish
      w.onmessage = ({ data }) => {
        if (data.notice) {
          advance(data.notice)
          return
        }
        if (data.generated instanceof Blob) {
          advance('Reading solid surfaces…')
          data.generated
            .arrayBuffer()
            .then((bytes: ArrayBuffer) => {
              if (!disposed)
                w.postMessage(
                  { type: 'generated', bytes, faceOnly: data.faceOnly, includePreview: data.includePreview },
                  [bytes],
                )
            })
            .catch(() => {
              if (disposed) return
              workerBlocked = true
              finish(Error('Could not open the temporary solid.'))
            })
          return
        }
        if (data.unreadable) workerBlocked = true
        finish(data.error ? Error(data.error) : undefined, data)
      }
      w.onerror = (e) => {
        e.preventDefault()
        finish(Error('Could not start the background editor.'))
        stop()
      }
      try {
        w.postMessage(data)
      } catch {
        finish(Error('Could not start the background editor.'))
        stop()
      }
    })
  }
  try {
    if (workerBlocked) throw Error('Inline worker file access is unavailable.')
    progress?.('Starting the solid editor…')
    worker = await take(signal)
    if (!signal.aborted) progress?.('Preparing the solid…')
    if (signal.aborted) return cancel()
    const { edges, bytes, positions, bounds } = await send({
      type: 'open',
      ...options,
      packet: packSolids(options.existing ? [] : features),
      existing: options.existing ? withoutDisplay(options.existing) : undefined,
      combines: steps,
    })
    if (signal.aborted) return cancel()
    const source = 'data:application/step;base64,' + encodeBytes(new Uint8Array(bytes))
    return {
      edges,
      data: source,
      positions,
      bounds,
      finish: async (spec) => (await send({ type: 'finish', spec })).positions,
      dispose: () => {
        signal.removeEventListener('abort', stop)
        const w = worker
        if (!w || disposed) return
        if (rejectPending) return stop()
        send({ type: 'close' }).then(
          () => release(w),
          () => w.terminate(),
        )
        disposed = true
      },
    }
  } catch (error) {
    signal.removeEventListener('abort', stop)
    worker?.terminate()
    if (signal.aborted) return cancel()
    // A local HTML file on WebKit may not read blobs from a worker. Keep the same exact solid
    // operations there or where blob workers are disabled, with a synchronous preview.
    if (
      worker &&
      !workerBlocked &&
      !disposed &&
      !(error instanceof Error && error.message.includes('STEP engine'))
    )
      throw error
    if (error instanceof Error && /too long|in time/.test(error.message)) throw error
    progress?.(foreground)
    const { exportSTEP, sourceBlob, edgeModel } = await import('./step.ts')
    const file = options.existing ? sourceBlob(options.existing) : await exportSTEP(features, steps)
    if (file.size > 16 * 1024 * 1024) throw Error('Choose a simpler part under 16 MB.')
    const data =
      options.existing?.sourceSTEP ||
      'data:application/step;base64,' + encodeBytes(new Uint8Array(await file.arrayBuffer()))
    const model = await edgeModel(file, options.faceOnly)
    if (signal.aborted) {
      model.dispose()
      return cancel()
    }
    return {
      edges: model.edges,
      positions: model.positions,
      bounds: model.bounds,
      data,
      finish: async (spec) => model.finish(spec),
      dispose: model.dispose,
    }
  }
}

// Pick edges uses the same worker and cancellation path as direct dragging.
// Serialize requests and ignore superseded edits before crossing the boundary.
export async function prepareAdvanced(doc: Drawing, f: Feature, request: EdgeRequest, signal: AbortSignal) {
  const existing = request.edit && f.edgeFinish ? f : undefined
  const { sources } = solidHistory(doc, f, request.replaceRim)
  const engine = await prepareEdges(doc, f, signal, {
    existing,
    includePreview: true,
    replaceRim: request.replaceRim,
  })
  try {
    const preview = place(engine.positions!, f.color, engine.bounds)
    const spec: EdgeFinish = existing?.edgeFinish ??
      request.seed ?? {
        kind: request.mode,
        keys: [],
        size: request.replaceRim ? f.size || 1 : 1,
      }
    if (spec.keys.some((k) => !engine.edges.some((e) => e.key === k)))
      throw Error('Pick these edges again on the original part.')
    let chain: Promise<void> = Promise.resolve()
    let revision = 0
    function compute(change: EdgeFinish) {
      const id = ++revision
      const job = chain.then(async () => {
        if (id !== revision || signal.aborted) return
        const positions = await engine.finish(change)
        if (id === revision && !signal.aborted) return place(positions, f.color)
      })
      chain = job.then(
        () => {},
        () => {},
      )
      return job
    }
    return { model: engine, existing, preview, spec, data: engine.data, sources, compute }
  } catch (e) {
    engine.dispose()
    throw e
  }
}
export type AdvancedDraft = Awaited<ReturnType<typeof prepareAdvanced>>
type Job =
  | { type: 'loft'; spec: import('./model.ts').Loft }
  | { type: 'outline'; features: Feature[]; combines: Combine[]; pick: ProfilePick }
  | { type: 'interference'; features: Feature[]; combines: Combine[]; clearance: number }
  | ExportTask
  | { type: 'import-step'; file: Blob }
type JobResult =
  | { profile: FaceProfile }
  | { report: Report }
  | { file: Blob }
  | { positions: Float32Array; resolution?: number; parts?: number[]; bounds?: number[][] }
class UnsupportedWorker extends Error {}
export const foreground = 'This browser needs to work in the editor. Controls will pause during this step.'

// STEP exchange shares the idle OpenCascade worker with the edge editor.
// Closing the dialog terminates only the worker that owns that request.
async function exchange(job: Job, signal: AbortSignal, notice: (value: string) => void) {
  signal.throwIfAborted()
  // A local File handle can be unreadable inside a worker on mobile browsers.
  // Transfer its bytes instead and retain the original handle for fallback.
  const buffer = job.type === 'import-step' ? await job.file.arrayBuffer() : undefined
  signal.throwIfAborted()
  try {
    const w = await take(signal)
    if (signal.aborted) {
      release(w)
      signal.throwIfAborted()
    }
    return await new Promise<JobResult>((resolve, reject) => {
      function stop() {
        signal.removeEventListener('abort', abort)
        w.onmessage = w.onerror = w.onmessageerror = null
        w.terminate()
      }
      function abort() {
        stop()
        reject(signal.reason)
      }
      function unsupported() {
        stop()
        reject(new UnsupportedWorker())
      }
      signal.addEventListener('abort', abort, { once: true })
      w.onmessage = ({ data }) => {
        if (data.notice) {
          notice(data.notice)
          return
        }
        if (data.unreadable || data.error?.includes('STEP engine')) return unsupported()
        signal.removeEventListener('abort', abort)
        w.onmessageerror = null
        release(w)
        if (data.error) reject(Error(data.error))
        else resolve(data)
      }
      w.onerror = (event) => {
        event.preventDefault()
        unsupported()
      }
      w.onmessageerror = unsupported
      try {
        const payload =
          job.type === 'loft'
            ? job
            : job.type === 'import-step'
              ? { type: job.type, buffer }
              : {
                  type: job.type,
                  packet: packSolids(job.features),
                  combines: job.combines,
                  ...(job.type === 'interference'
                    ? { clearance: job.clearance }
                    : job.type === 'outline'
                      ? { pick: job.pick }
                      : { quality: job.quality }),
                }
        w.postMessage(payload, buffer ? [buffer] : [])
      } catch {
        unsupported()
      }
    })
  } catch (error) {
    signal.throwIfAborted()
    if (!(error instanceof UnsupportedWorker)) throw error
    notice(foreground)
    await new Promise((resolve) => window.setTimeout(resolve, 80))
    signal.throwIfAborted()
    const engine = await import('./step.ts')
    signal.throwIfAborted()
    if (job.type === 'loft') return { positions: await engine.loftGeometry(job.spec) }
    if (job.type === 'import-step') return await engine.importSTEP(job.file)
    if (job.type === 'outline')
      return {
        profile: await (await import('./outlineEngine.ts')).faceProfile(job.features, job.combines, job.pick),
      }
    if (job.type === 'interference')
      return {
        report: await (
          await import('./interference.ts')
        ).interference(job.features, job.combines, job.clearance),
      }
    if (job.type === 'print') return { file: await (await import('./printJob.ts')).printJob(job, () => {}) }
    return { file: await engine.exportSTEP(job.features, job.combines) }
  }
}
export async function previewLoft(
  spec: import('./model.ts').Loft,
  signal: AbortSignal,
  notice: (value: string) => void,
) {
  const data = await exchange({ type: 'loft', spec }, signal, notice)
  signal.throwIfAborted()
  if (!('positions' in data) || !data.positions.length)
    throw Error('The profiles did not produce a closed loft.')
  return data.positions
}
export async function readProfile(
  features: Feature[],
  combines: Combine[] | undefined,
  pick: ProfilePick,
  signal: AbortSignal,
  notice: (value: string) => void,
) {
  const data = await exchange({ type: 'outline', features, combines: combines || [], pick }, signal, notice)
  signal.throwIfAborted()
  if (!('profile' in data) || !data.profile?.loops?.length) throw Error('No closed outline on this face.')
  return data.profile
}
export async function writeSTEP(
  features: Feature[],
  combines: Combine[] | undefined,
  signal: AbortSignal,
  notice: (value: string) => void,
) {
  const data = await exchange({ type: 'export-step', features, combines: combines || [] }, signal, notice)
  signal.throwIfAborted()
  if (!('file' in data) || !data.file?.size) throw Error('No STEP file was produced.')
  return data.file
}
export async function writePrint(
  features: Feature[],
  combines: Combine[] | undefined,
  quality: PrintQuality,
  signal: AbortSignal,
  notice: (value: string) => void,
) {
  const data = await exchange({ type: 'print', features, combines: combines || [], quality }, signal, notice)
  signal.throwIfAborted()
  if (!('file' in data) || !data.file?.size) throw Error('No print file was produced.')
  return data.file
}
export async function readSTEP(file: Blob, signal: AbortSignal, notice: (value: string) => void) {
  const data = await exchange({ type: 'import-step', file }, signal, notice)
  signal.throwIfAborted()
  if (!('positions' in data)) throw Error('No STEP mesh was produced.')
  return { positions: data.positions, resolution: data.resolution, parts: data.parts, bounds: data.bounds }
}

export async function inspectFit(
  features: Feature[],
  combines: Combine[] | undefined,
  clearance: number,
  signal: AbortSignal,
  notice: (text: string) => void,
) {
  const data = await exchange(
    { type: 'interference', features, combines: combines || [], clearance },
    signal,
    notice,
  )
  signal.throwIfAborted()
  if (!('report' in data)) throw Error('No inspection report was produced.')
  return data.report
}
