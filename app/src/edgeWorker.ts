import { faceProfile } from './outlineEngine.ts'
import type { ProfilePick } from './faceProfile.ts'
import { interference } from './interference.ts'
import { unpackSolids, type Packet, type PrintQuality } from './solidExchange.ts'
import { printJob } from './printJob.ts'
import type { FaceOperation } from './faceOperation.ts'
import { loftGeometry, exportSTEP, importSTEP, edgeModel, sourceBlob, StepBuffer, loadKernel } from './step.ts'
import type { Combine, EdgeFinish, Feature } from './model.ts'

// One active solid edit per worker. The source shape stays in the worker, so
// a drag sends only the current keys + distance across the thread boundary.
type Request =
  | { type: 'loft'; spec: import('./model.ts').Loft }
  | { type: 'outline'; packet: Packet; combines: Combine[]; pick: ProfilePick }
  | { type: 'init'; wasm: string }
  | { type: 'interference'; packet: Packet; combines: Combine[]; clearance: number }
  | { type: 'export-step'; packet: Packet; combines: Combine[] }
  | { type: 'print'; packet: Packet; combines: Combine[]; quality?: PrintQuality }
  | { type: 'import-step'; buffer: ArrayBuffer }
  | {
      type: 'open'
      packet: Packet
      combines: Combine[]
      faceOnly?: boolean
      includePreview?: boolean
      existing?: Feature
    }
  | { type: 'generated'; bytes: ArrayBuffer; faceOnly?: boolean; includePreview?: boolean }
  | { type: 'finish'; spec: EdgeFinish | FaceOperation }
  | { type: 'close' }
let active: Awaited<ReturnType<typeof edgeModel>> | undefined
const scope = globalThis as unknown as {
  planeToPartOC?: string
  onmessage: (event: MessageEvent<Request>) => void
  postMessage: (value: unknown, transfer?: Transferable[]) => void
}
scope.onmessage = async ({ data }) => {
  try {
    if (data.type === 'init') {
      scope.planeToPartOC = data.wasm
      await loadKernel()
      scope.postMessage({ ready: true })
    } else if (data.type === 'loft') {
      const positions = await loftGeometry(data.spec)
      scope.postMessage({ positions }, [positions.buffer])
    } else if (data.type === 'outline') {
      const profile = await faceProfile(unpackSolids(data.packet), data.combines, data.pick, (notice) =>
        scope.postMessage({ notice }),
      )
      scope.postMessage({ profile })
    } else if (data.type === 'interference') {
      const report = await interference(unpackSolids(data.packet), data.combines, data.clearance, (notice) =>
        scope.postMessage({ notice }),
      )
      const transfers = report.results.flatMap((result) => (result.overlap ? [result.overlap.buffer] : []))
      scope.postMessage({ report }, transfers)
    } else if (data.type === 'export-step' || data.type === 'import-step' || data.type === 'print') {
      const status = (notice: string) => scope.postMessage({ notice })
      if (data.type === 'print') {
        const file = await printJob({ ...data, features: unpackSolids(data.packet) }, status)
        scope.postMessage({ file })
      } else if (data.type === 'export-step') {
        let last = -1
        const file = await exportSTEP(unpackSolids(data.packet), data.combines, (n, total) => {
          const percent = Math.floor((n * 100) / total)
          if (percent === last) return
          last = percent
          status(percent >= 99 ? 'Checking solid geometry…' : 'Building solids · ' + percent + '%')
        })
        scope.postMessage({ file })
      } else {
        const { positions, resolution, parts, bounds } = await importSTEP(
          new StepBuffer(data.buffer),
          undefined,
          status,
        )
        scope.postMessage({ positions, resolution, parts, bounds }, [positions.buffer])
      }
    } else if (data.type === 'open' || data.type === 'generated') {
      active?.dispose()
      active = undefined
      let file: Blob
      if (data.type === 'generated') {
        file = new StepBuffer(data.bytes)
      } else {
        if (!data.existing) {
          // The document can safely resolve the encoded Blob in all engines.
          // This round trip happens only when a selection first opens.
          let last = -1
          const generated = await exportSTEP(unpackSolids(data.packet), data.combines, (n, total) => {
            const progress = Math.floor((n / total) * 100)
            if (progress === last) return
            last = progress
            scope.postMessage({
              notice: progress === 100 ? 'Checking solid geometry…' : 'Building solid · ' + progress + '%',
            })
          })
          if (generated.size > 16 * 1024 * 1024) throw Error('Choose a simpler part under 16 MB.')
          scope.postMessage({
            generated,
            faceOnly: data.faceOnly,
            includePreview: 'includePreview' in data && data.includePreview,
          })
          return
        }
        file = sourceBlob(data.existing)
      }
      if (file.size > 16 * 1024 * 1024) throw Error('Choose a simpler part under 16 MB.')
      scope.postMessage({ notice: data.faceOnly ? 'Reading the selected face…' : 'Matching edges…' })
      const model = await edgeModel(file, data.faceOnly)
      active = model
      const bytes = await file.arrayBuffer()
      if (data.includePreview) {
        const positions = model.positions
        scope.postMessage({ edges: model.edges, bytes, positions, bounds: model.bounds }, [
          bytes,
          positions.buffer,
        ])
      } else scope.postMessage({ edges: model.edges, bytes }, [bytes])
    } else if (data.type === 'close') {
      active?.dispose()
      active = undefined
      scope.postMessage({ closed: true })
    } else {
      if (!active) throw Error('Select this edge again.')
      const positions = active.finish(data.spec)
      scope.postMessage({ positions }, [positions.buffer])
    }
  } catch (e) {
    scope.postMessage({
      error: e instanceof Error ? e.message : 'Could not finish that edge.',
      unreadable: [e, e instanceof Error ? e.cause : undefined].some(
        (reason) => reason instanceof DOMException && reason.name === 'NotReadableError',
      ),
    })
  }
}
