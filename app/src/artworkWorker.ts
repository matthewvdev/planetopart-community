import { convertArtwork, type ArtworkOptions, type TraceSettings } from './artwork.ts'
import type { Pixels } from './pictures.ts'

interface Job {
  source: ArrayBuffer | Pixels
  name: string
  options?: ArtworkOptions
  settings?: TraceSettings
}
self.onmessage = (event: MessageEvent<Job>) => {
  try {
    const { source, name, options, settings } = event.data
    const value = convertArtwork(source, name, options, settings)
    self.postMessage({ value })
  } catch (reason) {
    self.postMessage({ problem: reason instanceof Error ? reason.message : 'Could not read this drawing.' })
  }
}
