import { type Drawing, type Feature, offsets, round } from '../model.ts'
import { targets } from '../variables.ts'
import { type InputFeature, limits } from './recipe.ts'
import { localGeometry } from './variableRevision.ts'

// Only replay the validated, materialized drawing. In particular, keep the
// original mesh for a loft or a sculpt and never replay an agent's code.
export function featureStage(doc: Drawing, index: number) {
  const f = doc.features[index]
  if (!Number.isInteger(index) || !f || doc.features.length > limits.features)
    throw Error('Choose an existing step in this draft.')
  const build = (end: number) => {
    const features = doc.features.slice(0, end)
    const { meshes, size } = localGeometry({ ...doc, features })
    // The viewer needs the colors, but not a second copy of every vertex.
    return { doc: { features: features.map(({ mesh, ...rest }) => rest) }, meshes, size }
  }
  const before = index ? build(index) : undefined
  const after = build(index + 1)
  const body = after.meshes.find((m) => m.id === f.body)
  const prior = before?.meshes.find((m) => m.id === f.body)
  const delta = (body?.volume || 0) - (prior?.volume || 0)
  const marked = !!body?.owners.some((id) => isSurface(id, f.id))
  return { index, before, after, delta, marked }
}
export type StagePreview = ReturnType<typeof featureStage>

export const isSurface = (owner: string, id: string) => owner === id || owner.startsWith(id + '~')

function crossSection(f: Feature) {
  const dims = f.shape === 'circle' ? 'Ø' + round(f.w) : round(f.w) + ' × ' + round(f.d)
  return dims + ' mm'
}
const operation = { new: 'New body', join: 'Join', cut: 'Cut', intersect: 'Intersect' }
const instruction = (f: Feature, source: InputFeature) => {
  const section = crossSection(f)
  const extent = f.through ? 'all the way through' : round(f.h) + ' mm deep'
  if (source.shape === 'form') {
    const marks = source.strokes || []
    const count = marks.reduce((n, s) => n + (s.repeat || 1), 0)
    const brushes = [...new Set(marks.map((s) => s.mode))]
    return (
      `Start with a ${source.form || 'pebble'} form (${source.width} × ${source.depth} × ${source.height} mm).` +
      (count ? ` Apply ${count} brush ${count === 1 ? 'mark' : 'marks'} using ${brushes.join(' and ')}.` : '')
    )
  }
  if (source.shape === 'loft') {
    const sections = source.sections!
    return `Connect ${sections.length} sections with ${source.ruled ? 'straight spans' : 'a smooth loft'}. The sections run from ${sections[0].z} to ${sections.at(-1)!.z} mm along the local axis.`
  }
  if (f.revolve)
    return `Rotate the ${section} profile through ${round(f.revolve.angle)}° with an axis offset of ${round(f.revolve.offset)} mm.`
  if (f.drill) {
    const repeat = offsets(f).length
    let text = `Drill ${repeat === 1 ? 'one' : repeat} ${section} ${repeat === 1 ? 'hole' : 'holes'} ${extent}.`
    if (f.pattern?.count !== undefined)
      text += ` Space the centers evenly around a Ø${round(f.pattern.diameter)} mm circle.`
    else if (f.pattern) text += ` The centers are ${round(f.pattern.dx)} × ${round(f.pattern.dy)} mm apart.`
    if (f.drill.style === 'bore')
      text += ` Add a flat-bottomed counterbore, Ø${round(f.drill.head)} mm and ${round(f.drill.depth)} mm deep.`
    if (f.drill.style === 'sink')
      text += ` Add a conical countersink, Ø${round(f.drill.head)} mm with a ${round(f.drill.angle)}° angle.`
    return text
  }
  const kind =
    source.shape === 'profile'
      ? `${source.points!.length}-point profile`
      : f.shape === 'circle'
        ? 'circle'
        : 'rectangle'
  const shape = `a ${section} ${kind}`
  let text = f.op === 'cut' ? `Cut with ${shape}, ${extent}.` : `Extrude ${shape} by ${round(f.h)} mm.`
  if (f.radius) text += ` Round the corners to ${round(f.radius)} mm.`
  if (f.shell)
    text += ` Leave ${round(f.shell.wall)} mm walls, open at ${f.shell.open === 'both' ? 'both ends' : 'the ' + f.shell.open}.`
  if (f.size)
    text += ` Apply a ${round(f.size)} mm ${f.finish} to ${f.rim === 'both' ? 'both rims' : 'the ' + f.rim + ' rim'}.`
  return text
}

// Describe geometry and dependencies that can be verified from the drawing.
// Do not invent a functional requirement or a manufacturing tolerance.
export function explainStep(doc: Drawing, index: number, source: InputFeature) {
  const f = doc.features[index]
  if (!f || f.id !== source.id) throw Error('This step no longer matches the draft.')
  const body = doc.features.find((item) => item.id === f.body)!.name
  const support = doc.features.find((item) => item.id === f.support)
  const purpose = {
    new: 'This creates a separate body. You can select and move it independently.',
    join: `This joins the shape to “${body}”. It stays with that body when you move it.`,
    cut: `This removes material from “${body}”. Other bodies keep their shape.`,
    intersect: `Keep only the part of “${body}” inside the new shape.`,
  }
  const variableMap = new Map(doc.parameters?.variables.map((v) => [v.name.toLowerCase(), v]))
  const bindings = new Map(doc.parameters?.links.map((l) => [l.target, l.formula]))
  const all = targets(doc)
  const links = all.flatMap((t) => {
    const formula = bindings.get(t.key)
    if (t.id !== f.id || !formula) return []
    const variable = variableMap.get(formula.toLowerCase())
    const unit = t.angle ? '°' : t.field === 'holeCount' ? '' : ' mm'
    const related = new Set(
      all.flatMap((o) =>
        o.id !== f.id && bindings.get(o.key)?.toLowerCase() === formula.toLowerCase() ? [o.id] : [],
      ),
    )
    return [
      {
        key: t.key,
        label: t.name.split(' / ').at(-1),
        formula,
        value: round(t.value) + unit,
        variable,
        related: [...related],
      },
    ]
  })
  const tip =
    source.shape === 'form'
      ? 'Open Edit sculpt to keep shaping this mesh. Use Layers to adjust brush marks separately.'
      : source.shape === 'loft'
        ? 'Edit the section profiles in Loft to change how the shape flows.'
        : f.pattern
          ? 'Change the layout in one feature to move the whole pattern.'
          : f.through
            ? 'A through cut stays open when you make the body thicker.'
            : f.shell
              ? 'Changing wall thickness moves the inner surface and keeps the outside dimensions.'
              : f.revolve
                ? 'Change the angle to make a partial turn, or the axis offset to change the radius.'
                : f.op === 'new'
                  ? 'Try changing a dimension and check what still fits.'
                  : 'Select this feature to change it without redrawing the base.'
  return {
    op: operation[f.op],
    body,
    purpose: purpose[f.op],
    instruction: instruction(f, source),
    anchor:
      support && (!f.through || f.drill?.style !== 'plain')
        ? `The top of “${support.name}” guides this feature as the height changes.`
        : undefined,
    tip,
    links,
  }
}
