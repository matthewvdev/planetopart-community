import { measureOptions, type PairSettings } from '../review/pairStudy.ts'
import type { Study } from '../review/study.ts'
import { inspectScene } from '../exchange/scene.ts'
import { loadKernel } from '../step.ts'
import { checkAssembly } from '../sculpt/assembly.ts'
import { featureStage } from './buildSteps.ts'
import { studyValues } from '../review/study.ts'
import { expand, readDrawing, type Drawing } from '../model.ts'
import { projectText } from '../projectIO.ts'
import { snapshot } from '../review/snapshot.ts'
import { initKernel, buildSolids } from '../kernel.ts'
import { reviewRecipe } from './review.ts'
import { testVariables } from './variableRevision.ts'
import type { Variable } from '../variables.ts'
import type { Recipe } from './recipe.ts'

export type Job =
  | { sceneFile: File }
  | { fitOptions: Drawing; comparison: Study; pair: PairSettings }
  | { sculpt: Drawing; edited: import('../model.ts').Feature; excluded: Set<string> }
  | { walk: Drawing; index: number }
  | { study: Drawing; name: string; raw: string }
  | { model: Recipe; lesson?: import('./lessonLoft.ts').LessonSurface }
  | { compare: Blob | Drawing }
  | { drawing: Drawing; formulas: Variable[] }
type Init = { init: true; solid: string; cad: string }
const worker = globalThis as unknown as {
  planeToPartOC?: string
  onmessage: (event: MessageEvent<Job | Init>) => void
  postMessage: (value: unknown, transfer?: Transferable[]) => void
}

worker.onmessage = async ({ data }) => {
  try {
    if ('init' in data) {
      await initKernel(data.solid)
      if (data.cad) {
        worker.planeToPartOC = data.cad
        await loadKernel()
      }
      worker.postMessage({ ready: true })
      return
    }
    if ('sceneFile' in data) {
      const review = await inspectScene(data.sceneFile)
      const transfer = buffers(review.meshes)
      for (const part of review.parts) transfer.push(part.points.buffer as ArrayBuffer)
      worker.postMessage({ review }, transfer)
      return
    }
    if ('sculpt' in data) {
      const review = checkAssembly(data.sculpt, data.edited, data.excluded)
      const transfer = buffers([...review.before.meshes, ...review.after.meshes])
      for (const pair of review.pairs) if (pair.highlight) transfer.push(pair.highlight.buffer as ArrayBuffer)
      worker.postMessage({ review }, transfer)
      return
    }
    if ('walk' in data) {
      const review = featureStage(data.walk, data.index)
      const meshes = [...(review.before?.meshes || []), ...review.after.meshes]
      worker.postMessage({ review }, buffers(meshes))
      return
    }
    if ('fitOptions' in data) {
      const review = await measureOptions(data.fitOptions, data.comparison, data.pair, (measuring) =>
        worker.postMessage({ measuring }),
      )
      const transfer = review.rows.flatMap((row) =>
        row.fit?.overlap ? [row.fit.overlap.buffer as ArrayBuffer] : [],
      )
      worker.postMessage({ review }, transfer)
      return
    }
    if ('study' in data) {
      worker.postMessage({ review: studyValues(data.study, data.name, data.raw) })
      return
    }
    if ('compare' in data) {
      let drawing: Drawing
      if (data.compare instanceof Blob) {
        const text = await projectText(data.compare)
        try {
          drawing = readDrawing(JSON.parse(text))
        } catch {
          throw Error('Choose a valid .planetopart file for the earlier revision.')
        }
      } else drawing = data.compare
      const meshes = buildSolids(expand(drawing.features), drawing.combines)
      worker.postMessage({ review: snapshot(drawing, meshes) })
      return
    }
    const result = 'drawing' in data ? testVariables(data.drawing, data.formulas) : undefined
    const review = 'model' in data ? await reviewRecipe(data.model, data.lesson) : result!.preview
    worker.postMessage({ review: result || review }, buffers(review.meshes))
  } catch (e) {
    worker.postMessage({ error: e instanceof Error ? e.message : 'The model could not be built.' })
  }
}

function buffers(meshes: import('../model.ts').SolidMesh[]) {
  const all = meshes.flatMap((m) => [
    m.positions.buffer,
    m.normals.buffer,
    m.edges.buffer,
    ...(m.patches ? [m.patches.buffer] : []),
  ])
  return [...new Set(all)] as ArrayBuffer[]
}
