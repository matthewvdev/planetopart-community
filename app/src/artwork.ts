import { readSVG, type SvgDrawing } from './svg.ts'
import { svgSketches, type SvgPath } from './svgSketch.ts'
import { tracePicture, type TracedPicture } from './trace.ts'
import { pictureAnchors, type PicturePreview } from './pictureScale.ts'
import { pictureSketches } from './pictureSketch.ts'
import { isPicture, pixelsOf } from './pictureFile.ts'
import type { Pixels } from './pictures.ts'
import { readDrawing, uid, round, type Drawing } from './model.ts'
import { areas } from './sketch.ts'
import { extrudeRegions, type RegionDraft } from './regionTool.ts'
import { startOf, endOf, type Pt, type Curve } from './sketchTools.ts'
import { maxFile } from './exportLimits.ts'
import { projectBlob } from './projectIO.ts'

export type ScaleTo = { width?: number; height?: number; intoPage?: boolean }
export interface TraceSettings {
  tones?: number
  speck?: number
  background?: boolean
}
export interface ArtworkOptions extends ScaleTo, TraceSettings {
  lift?: number
  colors?: string[]
  /** Each color is one item with all its islands and holes, as for a logo on a face. Otherwise each island is one. */
  one?: boolean
}
/** The text of an SVG file, or a picture. */
export type Artwork = string | Pixels
export interface PalettePreview {
  name: string
  width: number
  height: number
  sure: boolean
  curves: number
  paths: number
  outlines: string
  layers: { fill: string; d: string; count: number }[]
  notes: [string, number][]
  picture?: PicturePreview
}
export type ArtworkReview = { file: File; insert: boolean; preview: PalettePreview }
const fileLabel = (name: string) => name.replace(/[.](svg|png|jpe?g|webp|gif)$/i, '').slice(0, 60) || 'Drawing'
function range(value: number, label: string) {
  if (!Number.isFinite(value) || value < 0.1 || value > 10000)
    throw Error(label + ' must be between 0.1 and 10,000 mm.')
}
function inspect(art: Artwork, name: string, size: ScaleTo, { tones, speck, background }: TraceSettings = {}) {
  const read = (to: ScaleTo): SvgDrawing | TracedPicture =>
    typeof art === 'string' ? readSVG(art, to) : tracePicture(art, { ...to, colors: tones, speck, background })
  if (size.width !== undefined) range(size.width, 'Width')
  if (size.height !== undefined) range(size.height, 'Height')
  if (size.width !== undefined && size.height !== undefined)
    throw Error('Set width or height to keep the original proportions.')
  let d = read(size)
  const extent = Math.max(d.width, d.height)
  if (extent > 10000 || extent < 0.1) {
    if (d.sure || size.width !== undefined || size.height !== undefined)
      throw Error('The drawing must fit within 10,000 mm and be at least 0.1 mm across.')
    d = read({ ...size, ...(d.width >= d.height ? { width: 100 } : { height: 100 }) })
  }
  if ((size.width !== undefined && d.width === 0) || (size.height !== undefined && d.height === 0))
    throw Error('Choose the nonzero dimension of this sketch.')
  const sketches = 'colorAt' in d ? pictureSketches(d, name) : svgSketches(d, name)
  if (!sketches.length) throw Error('This SVG does not contain usable curves.')
  if (sketches.length > 100) throw Error('More than 100 sketches. Split the drawing before import.')
  return { d, sketches }
}

// Construct only new path commands from geometric coordinates. No SVG tags,
// attributes, URLs, scripts, styles, or markup are copied into the editor.
const number = (value: number) => String(Math.round(value * 1e6) / 1e6)
const point = ([x, y]: Pt) => number(x) + ' ' + number(y)
function stroke(c: Curve) {
  if (c.kind === 'line') return 'L' + point(c.b)
  const r = number(c.r),
    arc = 'A' + r + ' ' + r + ' 0 '
  if (c.kind === 'circle')
    return arc + '1 1 ' + point([c.c[0] - c.r, c.c[1]]) + arc + '1 1 ' + point(startOf(c))
  return arc + (Math.abs(c.sweep) > 180 ? 1 : 0) + ' ' + (c.sweep > 0 ? 1 : 0) + ' ' + point(endOf(c))
}
export function pathData(curves: Curve[], closed: boolean) {
  return (
    curves.map((c, i) => (!closed || i === 0 ? 'M' + point(startOf(c)) : '') + stroke(c)).join('') +
    (closed ? 'Z' : '')
  )
}
function describe(name: string, d: SvgDrawing | TracedPicture, sketches: SvgPath[]): PalettePreview {
  const colors = new Map<string, { fill: string; d: string; count: number }>()
  let outlines = '',
    curves = 0
  for (const { path, painted } of sketches) {
    outlines += pathData(path.curves, false)
    curves += Object.keys(path.sketch!.curves).length
    const table = new Map(areas(path.sketch!).map((r) => [r.id, r]))
    for (const { color, picks } of painted) {
      const layer = colors.get(color) || { fill: color, d: '', count: 0 }
      for (const p of picks) {
        const region = table.get(p.id)
        if (!region) continue
        for (const loop of [region.outer, ...region.holes]) layer.d += pathData(loop, true)
        layer.count++
      }
      if (layer.count) colors.set(color, layer)
    }
  }
  return {
    name,
    curves,
    paths: sketches.length,
    width: d.width,
    height: d.height,
    sure: d.sure,
    layers: [...colors.values()],
    outlines,
    notes: [...d.notes.entries()],
    ...('colorAt' in d
      ? {
          picture: {
            frame: d.frame,
            anchors: pictureAnchors(d.frame, d.pieces),
            within: d.within,
            rough: d.rough,
          },
        }
      : {}),
  }
}
export function previewArtwork(art: Artwork, name: string, settings?: TraceSettings): PalettePreview {
  const label = fileLabel(name)
  const { d, sketches } = inspect(art, label, {}, settings)
  return describe(label, d, sketches)
}
export function importArtwork(art: Artwork, fileName: string, options: ArtworkOptions = {}): Drawing {
  const name = fileLabel(fileName)
  const { sketches } = inspect(
    art,
    name,
    {
      width: options.width,
      height: options.height,
      intoPage: options.intoPage,
    },
    options,
  )
  let doc: Drawing = {
    id: uid(),
    modified: Date.now(),
    selected: '',
    name,
    features: [],
    paths: sketches.map((s) => s.path),
  }
  if (options.lift !== undefined) {
    range(options.lift, 'Thickness')
    const requested = options.colors ? new Set(options.colors) : undefined
    const active = new Set<string>()
    let count = 0
    for (const { path, painted } of sketches) {
      const regions = areas(path.sketch!)
      const lookup = new Map(regions.map((a, i) => [a.id, i]))
      for (const { color, picks } of painted) {
        if (requested && !requested.has(color)) continue
        const indexes = picks.map((p) => lookup.get(p.id))
        if (!indexes.length || indexes.some((i) => i === undefined))
          throw Error('An enclosed area changed at this size. Try a larger width or import the sketch.')
        const draft: RegionDraft = {
          areas: regions,
          op: 'new',
          source: [],
          paths: [],
          sketchId: path.id,
          plane: path.plane,
          level: path.level,
          picked: new Set(indexes as number[]),
          one: options.one,
          height: round(options.lift),
        }
        const before = doc.features.length
        const patch = extrudeRegions(doc, draft)
        // A color can have several islands. Each island keeps its own holes.
        const features = patch.features.map((f, i) =>
          i < before
            ? f
            : {
                ...f,
                color,
                name: f.op === 'new' ? name.slice(0, 39) + ' ' + ++count : f.name,
              },
        )
        doc = { ...doc, ...patch, features, selected: doc.selected || patch.selected }
        active.add(color)
      }
    }
    if (!count) throw Error('Choose a filled color or import the outlines as a sketch.')
    if (requested && requested.size !== active.size)
      throw Error('A color lost its filled area at this size. Try a larger width or import the sketch.')
  }
  const checked = readDrawing(doc)
  projectBlob(checked)
  return checked
}

/** What is in the file. A picture is unpacked here, because not every worker can do that. */
export async function artworkSource(file: File): Promise<ArrayBuffer | (Pixels & { data: Uint8ClampedArray })> {
  const picture = isPicture(file.name)
  if (file.size > maxFile) throw Error((picture ? 'Pictures' : 'SVG files') + ' can be up to 16 MB.')
  const bytes = await file.arrayBuffer()
  return picture ? pixelsOf(bytes) : bytes
}

export function convertArtwork(
  source: ArrayBuffer | Pixels,
  name: string,
  options?: ArtworkOptions,
  settings?: TraceSettings,
) {
  const art = 'byteLength' in source ? new TextDecoder().decode(source) : source
  return options === undefined ? previewArtwork(art, name, settings) : importArtwork(art, name, options)
}

export function artworkFile(file: File, options: ArtworkOptions): Promise<Drawing>
export function artworkFile(
  file: File,
  options?: ArtworkOptions,
  settings?: TraceSettings,
): Promise<Drawing | PalettePreview>
export async function artworkFile(file: File, options?: ArtworkOptions, settings?: TraceSettings) {
  return convertArtwork(await artworkSource(file), file.name, options, settings)
}
