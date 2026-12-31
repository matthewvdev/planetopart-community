import DrawingWorker from './artworkWorker.ts?worker&inline'
import {
  artworkFile,
  artworkSource,
  convertArtwork,
  type ArtworkOptions,
  type TraceSettings,
  type PalettePreview,
} from './artwork.ts'
import type { Drawing } from './model.ts'

export function processArtwork(
  file: File,
  signal: AbortSignal,
  options?: undefined,
  settings?: TraceSettings,
): Promise<PalettePreview>
export function processArtwork(file: File, signal: AbortSignal, options: ArtworkOptions): Promise<Drawing>
export async function processArtwork(
  file: File,
  signal: AbortSignal,
  options?: ArtworkOptions,
  settings?: TraceSettings,
): Promise<Drawing | PalettePreview> {
  signal.throwIfAborted()
  // WebKit can lose access to a local File when it is cloned into a blob
  // worker. Transfer ownership of the bounded bytes, then decode off the UI.
  const source = await artworkSource(file)
  signal.throwIfAborted()
  let worker: Worker
  try {
    worker = new DrawingWorker({ name: 'PlaneToPart · Artwork import' })
  } catch {
    return convertArtwork(source, file.name, options, settings)
  }
  return new Promise((resolve, reject) => {
    let stopped = false
    const finish = () => {
      stopped = true
      signal.removeEventListener('abort', cancel)
      worker.onmessage = worker.onmessageerror = worker.onerror = null
      worker.terminate()
    }
    const cancel = () => {
      finish()
      reject(signal.reason)
    }
    signal.addEventListener('abort', cancel, { once: true })
    worker.onmessage = (event) => {
      if (stopped) return
      finish()
      if (event.data.problem) reject(Error(event.data.problem))
      else resolve(event.data.value)
    }
    worker.onmessageerror = () => {
      finish()
      reject(Error('The drawing is too large. Try a smaller file.'))
    }
    worker.onerror = (e) => {
      e.preventDefault()
      if (stopped) return
      finish()
      if (signal.aborted) return reject(signal.reason)
      // A browser might refuse blob workers in an offline file.
      if (!e.filename && !e.lineno) artworkFile(file, options, settings).then(resolve, reject)
      else reject(Error('Could not convert this drawing. Try a smaller or simpler file.'))
    }
    try {
      const buffer = 'byteLength' in source ? source : (source.data.buffer as ArrayBuffer)
      worker.postMessage({ source, name: file.name, options, settings }, [buffer])
    } catch (reason) {
      finish()
      reject(reason)
    }
  })
}
