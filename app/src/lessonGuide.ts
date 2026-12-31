import { isWatchStep } from './watchSteps.ts'
import { buildCue } from './buildGuide'
import { v8Cue } from './v8Guide'
import { watchCue } from './watchGuide'
import { isAssemblyStep } from './guidedAssemblies.ts'
import { isBuildStep } from './guidedBuilds.ts'
import { ed } from './store'
import { findKey, dialOf, practiceRing, type Task } from './tutorialPart'
import type { Feature } from './model'
import type { lesson } from './lessons'

// A pointer is a view of the current edit. It never performs a step or
// advances the model. A target can disappear when tools switch or panels fold.
export type Cue = {
  targets: string[]
  text?: string
  tag?: string
  rim?: 'housing' | 'dial'
}
const tip = '.coach [aria-label="Step hint"]'
const go = '.coach-go'
const control = (...names: string[]) => names.map((name) => '=' + name)
const dot = (n: number) => '[data-target="' + n + '"] > circle:first-of-type'
const field = (name: string) => '[aria-label="' + name + '"]'
const handle = [field('Handle dimension'), field('Tool amount')]
const near = (value: number, goal: number) => Math.abs(value - goal) <= 0.02
function aim(targets: string[], text?: string, tag?: string, rim?: Cue['rim']): Cue {
  return { targets, text, tag, rim }
}
function point(n: number, text?: string, tag?: string) {
  return aim([dot(n)], text, tag)
}
const set = (label: string, value: string, text?: string) =>
  aim([field(label)], text || 'Set ' + label + ' to ' + value + '.', value)
const close = () => aim(['[title="Close sidebar"]'], 'Close the sidebar to return to the model.')
const undo = (text = 'Undo the last edit and try again. Step hint lets you restart in a copy.') =>
  aim(['[title="Undo"]', tip], text)
const blocked = () => ed.compact && ed.sideOpen && !ed.panel
const enter = (value: string, text: string) => (blocked() ? close() : aim(handle, text, value))
const kit = (name: string, text?: string) => aim(control(name), text)
const tool = (name: string, text?: string) =>
  blocked()
    ? close()
    : aim(['.toolbar [data-help-tool="' + name + '"]'], text || 'Choose ' + name + ' in the toolkit.')
const pathTool = (name: string, text?: string) =>
  aim(['.path-tools [data-help-tool="' + name + '"]'], text || 'Choose ' + name + ' in the path panel.')
const sidebar = (targets: string[], text: string, tag?: string) =>
  ed.sideOpen
    ? aim(targets, text, tag)
    : aim(
        [ed.compact ? '[title="Items and properties"]' : '[title="Open sidebar"]'],
        'Open the sidebar for Items and Properties.',
      )
const selected = (f: Feature) => ed.sel?.id === f.id && !ed.selectedBody
const select = (f: Feature) =>
  sidebar(['.entry[data-item-id="' + f.id + '"]'], 'Select ' + f.name + ' in Items.')
const properties = (f: Feature, targets: string[], text: string, tag?: string) =>
  selected(f) ? sidebar(targets, text, tag) : select(f)
const property = (f: Feature, label: string, value: number, position = false) =>
  properties(
    f,
    [...(position ? ['.position-fields:not([open]) > summary'] : []), field(label)],
    (position ? 'Expand Position and set ' : 'In Properties, set ') + label + ' to ' + value + ' mm.',
    value + ' mm',
  )
const project = (name: string, text?: string) =>
  ed.panel === 'project'
    ? kit(name, text || 'Choose ' + name + ' in the project menu.')
    : blocked()
      ? close()
      : aim(['header [aria-label="Project menu"]'], 'Open the project menu to find ' + name + '.')
const top = (f: Feature, name?: string) => {
  if (blocked()) return close()
  if (ed.tool !== 'select') return tool('Select')
  if (ed.selectedFace?.of === f.id && ed.selectedFace.key === 'top')
    return name
      ? aim(['[title="' + name + ' on face"]'], 'Choose ' + name + ' on face in the face toolbar.')
      : undefined
  if (ed.selectedFace)
    return aim(['[title="Clear face"]', dot(1)], 'Clear the selected face and tap the marked top face once.')
  return point(1, 'Tap the marked top face of ' + f.name + ' once.', 'Top face')
}
function onFace(f: Feature, name: string): Cue {
  return top(f, name)!
}
const pathItem = (id: string) =>
  sidebar(['.path-item .entry[title="Edit ' + CSS.escape(id) + '"]'], 'Open ' + id + ' in Items.')
const section = () =>
  ed.tool === 'measure'
    ? aim(['[title="Section view (X)"]'], 'Choose Section to inspect a slice through the model.')
    : tool('Measure', 'Choose Measure to find Section view.')
const dismiss = () => aim(['.dialog [title="Close"]', '.sheet-top .primary'], 'Close the panel to continue.')
export function tutorialCue(task: Task, checked: boolean, content: ReturnType<typeof lesson>): Cue {
  const base = ed.fs[0],
    final = ed.fs.at(-1),
    pen = ed.path,
    draft = ed.holes,
    key = findKey(ed.doc),
    dial = dialOf(ed.doc)
  const started = !!ed.stage?.startPoint
  const chain = pen?.chain.length || 0
  const active = ed.tool
  const mobile = ed.compact
  if (checked) {
    if (ed.compact && ed.sideOpen && !ed.panel) return aim(['[title="Close sidebar"]'])
    if (ed.panel === 'sheet') return aim(['.sheet-top .primary'])
    if (ed.panel === 'export') return dismiss()
    return aim([go], undefined, undefined, task === 'bevel' ? 'housing' : task === 'round' ? 'dial' : undefined)
  }
  if (ed.visibleError) return undo('Fix the highlighted edit or choose Undo to try again.')
  if (isWatchStep(task)) return watchCue(task)
  if (isAssemblyStep(task)) return v8Cue(task)
  if (isBuildStep(task)) return buildCue(task)
  if (!base && task !== 'outline')
    return undo('Restore the original part with Undo, or restart this step from Step hint.')
  if (task === 'offset' && ed.fs.length > 1 && ed.panel !== 'offset')
    return undo('Undo the offset, then enter 4 mm in Offset on face.')
  if (task === 'loft' && base?.loft && active !== 'loft')
    return undo('Undo the loft. Use a circle with diameter 16 mm and height 24 mm.')
  if (task === 'art' && ed.doc.combines?.length && ed.panel !== 'artwork')
    return undo('Undo the artwork and insert it again. Choose Engrave at 0.8 mm.')
  if (task === 'plane' && ed.doc.planes?.length && !ed.construction)
    return undo('Undo this plane, then choose Angle and enter 25°.')
  if (task === 'rules' && ed.doc.paths?.[0]?.sketch?.constraints.length && !pen?.picked.length)
    return aim(
      ['[title="Undo path edit"]', '[title="Undo"]', tip],
      'Undo the last constraint, then select the marked line and set its size to 31 mm.',
    )
  const cut = ed.fs[1]
  if ((task === 'ring' || task === 'text') && cut) {
    const depth = task === 'ring' ? 4 : 1
    const correctOutline = task === 'ring' ? practiceRing(cut) : cut.pathLink
    if (correctOutline && cut.op === 'cut' && !cut.through && !near(cut.h, depth))
      return property(cut, 'Cut depth', depth)
    if (cut.pathLink && (cut.op !== 'cut' || cut.through))
      return undo('Undo the pull and choose Subtract to make a blind cut.')
    if (task === 'text' && cut.pathLink && !pen)
      return properties(cut, ['=Edit text'], 'Choose Edit text in Properties to replace the default label.')
    if (!pen) return undo()
  }
  switch (task) {
    case 'outline':
      if (base) {
        if (base.shape !== 'rect') return undo()
        if (!near(base.w, 110)) return property(base, 'Width', 110)
        if (!near(base.d, 70)) return property(base, 'Depth', 70)
        if (!near(base.x, 0)) return property(base, 'Horizontal', 0, true)
        return property(base, 'Vertical', 0, true)
      }
      if (blocked()) return close()
      if (active !== 'rect') return tool('Rectangle', 'Choose Rectangle to start the housing.')
      return started
        ? point(2, 'Tap dot 2 to finish the 110 × 70 mm rectangle. Then choose Next.', 'Second corner')
        : point(1, 'Tap dot 1, then dot 2. When this bar turns green, choose Next.', 'Start here')
    case 'height':
      if (!selected(base)) return select(base)
      if (active !== 'extrude') return tool('Extrude')
      return enter('28 mm', 'Tap the number by the blue arrow. Enter 28 mm and confirm.')
    case 'bevel':
    case 'round': {
      const housing = task === 'bevel'
      const f = housing ? base : dial
      if (!f) return undo()
      if (housing && !near(f.radius, 7)) return property(f, 'Corner radius', 7)
      if (!selected(f)) return select(f)
      if (blocked()) return close()
      if (active !== (housing ? 'chamfer' : 'fillet'))
        return housing
          ? tool('Chamfer', 'Choose Chamfer to bevel the top rim.')
          : tool('Fillet', 'Choose Fillet to round the dial.')
      if (f.rim !== 'top')
        return set('Finish edges', 'Top', 'Choose Top to select every edge around the upper rim.')
      return aim(
        handle,
        'Enter 2 mm for the ' + (housing ? 'chamfer distance.' : 'fillet radius.'),
        '2 mm',
        housing ? 'housing' : 'dial',
      )
    }
    case 'triangle':
      return onFace(base, 'Path')
    case 'close':
      if (!pen) return onFace(base, 'Path')
      if (pen.guide) return kit('Construction', 'Turn off Construction to draw solid edges.')
      if (pen.item.curves.length === 2 && !chain)
        return kit('Close loop', 'Choose Close loop to join the two free ends.')
      if (pen.mode !== 'line' && !chain) return pathTool('Line', 'Choose Line to draw the triangle.')
      if (chain >= 3)
        return point(1, 'Return to dot 1 to close the triangle. Its center should fill blue.', 'Close here')
      return point(
        chain + 1,
        chain === 0
          ? 'Start at dot 1. Connect 2 and 3, then return to dot 1.'
          : chain === 1
            ? 'Tap dot 2 at the tip of the play key.'
            : 'Tap dot 3 for the last corner.',
      )
    case 'raise':
    case 'recess':
    case 'button': {
      if (key) {
        if (task === 'button' && key.op === 'new') return property(key, 'Height', 6)
        if (task === 'raise' && key.op === 'join' && !near(key.h, 6)) return property(key, 'Height', 6)
        if (task === 'recess' && key.op === 'cut' && !key.through && !near(key.h, 3))
          return property(key, 'Cut depth', 3)
        return undo('Choose Undo in the editor to bring back the filled triangle.')
      }
      if (!ed.profilePull)
        return aim(
          ['[data-area="closed"]', '=Pull profile'],
          'Tap inside the filled triangle to select the whole profile.',
          'Select fill',
        )
      if (task === 'button' && ed.regions?.op !== 'new')
        return set('Region operation', 'New body', 'Choose New body so the button stays separate.')
      if (task === 'raise' && ed.regions?.op !== 'join')
        return set('Region operation', 'Union', 'Choose Union to raise the play key from the case.')
      if (task === 'recess') {
        if (ed.regions?.op === 'cut') return enter('3 mm', 'Enter 3 mm to cut a shallow pocket into the case.')
        return set('Region operation', 'Subtract', 'Choose Subtract, then enter a depth of 3 mm.')
      }
      return enter(
        '6 mm',
        task === 'raise'
          ? 'Pull the arrow up or enter 6 mm to raise the triangle.'
          : 'Enter 6 mm for the separate play key.',
      )
    }
    case 'dial':
    case 'slot':
    case 'slider':
    case 'lights': {
      const indicator = task === 'lights'
      const slot = task === 'slot'
      const slider = task === 'slider'
      const drawing = slot ? 'slot' : slider ? 'rect' : 'circle'
      const name = slot || slider ? 'Rectangle' : 'Circle'
      const lamps = ed.fs.filter((f) => f.shape === 'circle' && !f.drill && f.w < 10 && f.y < -10)
      const part = indicator
        ? lamps.at(-1)
        : task === 'dial'
          ? dial || ed.fs.find((f) => f.shape === 'circle' && !f.drill)
          : final &&
              final !== base &&
              !final.drill &&
              (slider
                ? final.shape === 'rect' && !final.points && !final.pathLink && final.w < 25
                : final.w > 25 && final.y < -10)
            ? final
            : undefined
      if (!part) {
        if (blocked()) return close()
        if (slot && active === 'rect')
          return set('Sketch shape', 'Slot', 'Change Sketch shape from Rectangle to Slot.')
        if (active !== drawing) return onFace(base, name)
        if (slot && !near(ed.slotWidth, 6)) return set('Slot width', '6 mm')
        if (started)
          return point(2, indicator ? 'Tap the small dot to the right for a 2 mm radius.' : 'Finish at dot 2.')
        return point(
          1,
          indicator ? 'Drag from dot 1 to the small point beside it.' : 'Tap dot 1 and then dot 2.',
        )
      }
      if (!selected(part)) return select(part)
      if (slot && (!near(part.w, 41) || !near(part.d, 6) || !near(part.x, -12.5) || !near(part.y, -20)))
        return undo('Undo the slot and use both dots with Slot width set to 6 mm.')
      if (!slot) {
        const x = indicator ? 20 + (lamps.length - 1) * 8 : slider ? -15 : 20
        const y = task === 'dial' ? 5 : -20
        const w = indicator ? 4 : slider ? 10 : 32
        if (!near(part.w, w)) return property(part, slider ? 'Width' : 'Diameter', w)
        if (slider && !near(part.d, 12)) return property(part, 'Depth', 12)
        if (!near(part.x, x)) return property(part, 'Horizontal', x, true)
        if (!near(part.y, y)) return property(part, 'Vertical', y, true)
        if (!near(part.z, 28)) return undo('Undo the sketch and start on the top face of the housing.')
        if (indicator && part.op === 'new' && near(part.h, 1.5))
          return properties(
            part,
            ['.properties .actions button:not([title])'],
            'Choose Duplicate in Properties to copy the indicator.',
          )
      }
      if (blocked()) return close()
      if (active !== 'extrude') return tool('Extrude')
      if (slot && (part.op !== 'cut' || part.through)) return set('Extrusion type', 'Subtract')
      if (!slot && part.op !== 'new')
        return set('Extrusion type', 'New body', 'Choose New body so the part stays separate.')
      const height = slider ? 5 : indicator ? 1.5 : slot ? 4 : 10
      return enter(height + ' mm', 'Enter ' + height + ' mm for the ' + (slot ? 'cut depth.' : 'height.'))
    }
    case 'shell':
      if (!base?.shell)
        return properties(base, ['=Shell'], 'Choose Shell in Properties to hollow out the case.')
      if (base.shell.open !== 'bottom')
        return properties(
          base,
          [field('Shell opening')],
          'Set Opening to Bottom to keep the top face.',
          'Bottom',
        )
      return property(base, 'Wall thickness', 6)
    case 'mounts':
      if (!draft && ed.fs.some((i) => i.body === base.id && i.drill))
        return undo(
          'Undo these holes. Use one counterbore at offsets 45 and 25 mm and mirror it to all four corners.',
        )
      if (!draft) return onFace(base, 'Hole')
      if (draft.face.of !== base.id || draft.face.key !== 'top')
        return aim(['[title="Cancel hole"]'], 'Cancel this hole and select the top of the housing.')
      if (draft.circle)
        return kit('Individual', 'Choose Individual to place one mounting hole before mirroring.')
      if (draft.drill.style !== 'bore')
        return kit('Counterbore', 'Choose Counterbore for a recessed screw head.')
      if (!draft.through) return kit('Through', 'Choose Through so the screw hole stays open.')
      if (!near(draft.diameter, 5)) return set('Hole diameter', '5 mm')
      if (!near(draft.drill.head, 10)) return set('Head diameter', '10 mm')
      if (!near(draft.drill.depth, 3)) return set('Recess depth', '3 mm')
      if (!draft.centers.length) return kit('At face center', 'Choose At face center to place the first hole.')
      if (draft.centers.length === 1) {
        if (!draft.fromCenter) return kit('Face center', 'Use Face center as the coordinate reference.')
        if (!near(Math.abs(draft.centers[0][0]), 45)) return set('Hole offset X', '45 mm')
        if (!near(Math.abs(draft.centers[0][1]), 25)) return set('Hole offset Y', '25 mm')
        return kit('Mirror to four corners', 'Choose Mirror to four corners to copy the first hole.')
      }
      if (
        draft.centers.length !== 4 ||
        draft.centers.some(([x, y]) => !near(Math.abs(x), 45) || !near(Math.abs(y), 25))
      )
        return aim(
          ['[title="Remove center"]'],
          'Remove extra centers until one remains, then mirror it to all four corners.',
        )
      return draft.orbit
        ? kit('Cut 4 holes', 'Choose Cut 4 holes to finish the mounts.')
        : kit('Preview', 'Choose Preview to check all four counterbores.')
    case 'grips':
      if (!draft && ed.fs.some((i) => i.body === dial?.id && i.drill))
        return undo('Undo this cut and make ten blind holes on a 22 mm pitch circle.')
      if (!draft) return dial ? onFace(dial, 'Hole') : undo()
      if (draft.face.of !== dial?.id || draft.face.key !== 'top')
        return aim(['[title="Cancel hole"]'], 'Cancel this hole and select the top of the dial.')
      if (draft.drill.style !== 'plain') return kit('Simple', 'Choose Simple for straight-sided grips.')
      if (!draft.circle) return kit('Bolt circle', 'Choose Bolt circle to space the grips evenly.')
      if (!near(draft.diameter, 2.5)) return set('Hole diameter', '2.5 mm')
      if (!near(draft.circle.diameter, 22)) return set('Pitch diameter', '22 mm')
      if (draft.circle.count !== 10) return set('Hole count', '10')
      if (draft.through) return kit('Blind', 'Choose Blind to make shallow grips.')
      if (!near(draft.length, 1.5)) return set('Hole depth', '1.5 mm')
      return kit('Cut 10 holes', 'Choose Cut 10 holes to finish the pattern.')
    case 'route': {
      const saved = ed.doc.paths?.find((p) => !p.support && !p.hidden)
      if (!pen) return saved ? pathItem(saved.name) : tool('Path')
      if (pen.item.plane !== 'xy' || pen.item.support) return set('Path plane', 'XY')
      if (!near(pen.item.level, 14)) return set('Path plane offset', '14 mm')
      if (pen.guide) return kit('Construction', 'Turn off Construction to draw the cable.')
      if (chain === 2 && pen.mode !== 'tangent')
        return pathTool('Tangent', 'Choose Tangent for the cable bend.')
      if (chain >= 4) return kit('End', 'Choose End to keep this route open.')
      if (chain !== 2 && pen.mode !== 'line') return pathTool('Line')
      return point(chain + 1, 'Tap dot ' + (chain + 1) + (chain === 2 ? ' for the end of the arc.' : '.'))
    }
    case 'sweep': {
      const cable = ed.doc.paths?.find((p) => !p.support && !p.hidden && p.curves.some((c) => c.kind === 'arc'))
      if (ed.sweep)
        return aim(
          [field('Sweep width'), '=Create sweep'],
          'Set Sweep width to 5 mm, then choose Create sweep.',
        )
      if (!pen) return cable ? pathItem(cable.name) : undo()
      return kit('Sweep', 'Choose Sweep at the bottom of the path panel.')
    }
    case 'measure':
      if (active !== 'measure') return tool('Measure')
      if (ed.measureMode !== 'edges')
        return set('Measure mode', 'Edges', 'Choose Edges to measure a round opening.')
      if (ed.inspections.length)
        return point(1, 'That edge is a different size. Tap the marked rim of the smaller opening for Ø5 mm.')
      return point(1, 'Tap the marked inner edge to measure the 5 mm hole.')
    case 'section':
      if (!ed.section) return section()
      if (ed.section.axis !== 1) return kit('XZ', 'Choose XZ for a vertical cut through the case.')
      return set('Section position', '25 mm', 'Set the section position to 25 mm to inspect the rear holes.')
    case 'drawing':
    case 'export':
      if (ed.panel === 'sheet') return aim(['.sheet-top .primary'], 'Check the drawing, then save the sheet.')
      if (ed.panel !== 'export')
        return blocked() ? close() : aim(['header .export'], 'Open Export in the header.')
      return task === 'drawing'
        ? aim(['~Drawing sheet'], 'Choose Drawing sheet.')
        : aim(['~PlaneToPart project'], 'Choose PlaneToPart project to save an editable copy.')
    case 'edge':
      if (!ed.direct)
        return aim([dot(1)], 'Select the marked front edge. The blue handle edits that edge.', 'Pick the edge')
      if (ed.direct.pending) return aim([field('Done editing edge')], 'Finishing the edge…')
      if (ed.direct.dirty && !ed.direct.dragging)
        return aim([field('Done editing edge')], 'Choose the check mark to finish editing the edge.')
      if (ed.direct.add && ed.direct.groups.some((g) => g.name === 'Top loop'))
        return aim(
          ['~Top loop', field('Select multiple edges')],
          'Choose Top loop to select the whole upper rim, or tap more edges.',
        )
      if (ed.direct.count > 1)
        return aim(
          [field('Drag edge finish'), field('Edge size')],
          ed.direct.count + ' edges selected. Drag up to round them or down to chamfer them.',
        )
      return aim(
        [field('Drag edge finish'), field('Edge size')],
        mobile
          ? 'Tap + to add edges. Drag the blue handle up to round or down to chamfer.'
          : 'Shift-click to add edges. Drag the blue handle up to round or down to chamfer.',
      )
    case 'spacing':
      if (ed.panel === 'spacing')
        return aim(
          [field('Center spacing'), field('Both diameters'), '=Midpoint', '=Apply spacing'],
          content.instruction,
        )
      return properties(base, ['=Hole spacing'], 'Choose Hole spacing in the plate’s Properties.')
    case 'art':
      if (ed.panel === 'artwork')
        return aim(
          ['=Engrave', field('SVG thickness'), '=Engrave artwork'],
          'Choose Engrave, enter 0.8 mm and choose Engrave artwork.',
        )
      if (!ed.selectedFace && active === 'select' && !blocked())
        return point(1, 'Tap the top face. Step hint has a practice SVG if you need one.', 'Top face')
      return (
        top(base) ??
        project(
          'Insert into design',
          'Choose Insert into design, then open the practice SVG or your own artwork.',
        )
      )
    case 'align':
      if (!ed.alignment && ed.tutorial?.events?.includes('aligned') && ed.past.length)
        return undo('Undo the alignment. Choose the two marked rims, set the gap to −36 mm and Twist to 30°.')
      if (!ed.alignment) return project('Align faces')
      if (ed.alignment.slot === 'review')
        return aim(
          [field('Alignment gap'), field('Twist'), '=Align'],
          'Set the gap to −36 mm and Twist to 30°, then choose Align.',
        )
      return ed.alignment.slot === 'fixed'
        ? point(2, 'Select the fixed face.')
        : point(1, 'Select the face to move.')
    case 'text':
      if (ed.regions) {
        if (ed.regions.op !== 'cut') return set('Region operation', 'Subtract')
        return ed.profilePull
          ? enter('1 mm', 'Enter 1 mm to recess the lettering.')
          : aim(
              [field('Region height'), '.region-bar .primary'],
              'Enter 1 mm for the height, then confirm the cut.',
            )
      }
      if (!pen && ed.doc.paths?.[0]) return pathItem(ed.doc.paths[0].name)
      if (!pen) return onFace(base, 'Path')
      if (pen.wording)
        return pen.wording.text.trim() === 'Text' || !pen.wording.text.trim()
          ? aim([field('Text')], 'Replace Text with P8 or your own label.')
          : cut
            ? kit('Done', 'Choose Done to return to the engraving.')
            : kit('Extrude or engrave this text', 'Choose Extrude or engrave this text in the path panel.')
      if (pen.item.curves.length) {
        if (pen.mode !== 'select') return pathTool('Select')
        return aim(['[data-area="text"]'], 'Tap the outline of the lettering to edit it in the path panel.')
      }
      if (pen.mode === 'text') return point(1, 'Tap the marked spot for the label.')
      return pathTool('Text')
    case 'ring': {
      if (ed.profilePull) {
        if (ed.regions?.op !== 'cut') return set('Region operation', 'Subtract')
        return enter('4 mm', 'Enter 4 mm to cut the ring.')
      }
      if (!pen && ed.doc.paths?.[0]) return pathItem(ed.doc.paths[0].name)
      if (!pen) return onFace(base, 'Path')
      const n = pen.item.curves.filter((c) => c.kind === 'circle').length
      if (n < 2 && pen.mode !== 'circle') return pathTool('Circle')
      if (n < 2)
        return chain
          ? point(2, 'Tap dot 2 for a ' + (n ? 10 : 20) + ' mm radius.')
          : point(1, 'Tap dot 1 for the ' + (n ? 'inner' : 'outer') + ' circle’s center.')
      if (pen.mode !== 'select') return pathTool('Select')
      return aim(['[data-area="closed"]'], 'Tap the shaded ring between the two circles.')
    }
    case 'rules':
      if (!pen) return ed.doc.paths?.[0] ? pathItem(ed.doc.paths[0].name) : undo()
      if (pen.picked.length) return set('Curve size', '31 mm')
      return pen.mode === 'select' ? point(1, 'Select the marked line segment.') : pathTool('Select')
    case 'combine':
      if (active !== 'combine') return tool('Combine')
      return kit('Apply', content.instruction)
    case 'plane':
      if (!ed.construction) return top(base) ?? tool('Plane')
      return aim(
        ['=Angle', field('Plane angle'), '=Save & sketch'],
        'Choose Angle, enter 25° and choose Save & sketch.',
      )
    case 'loft':
      if (!selected(base)) return select(base)
      if (active !== 'loft') return tool('Loft')
      return aim(
        [field('Section profile'), field('Section diameter'), field('Section height'), '=Create loft'],
        'Choose Circle, enter diameter 16 mm and height 24 mm, then choose Create loft.',
      )
    case 'turn':
      if (!selected(base)) return select(base)
      if (base.revolve)
        return properties(
          base,
          [field('Sweep angle'), field('Axis offset')],
          'In Properties, set Sweep angle to 270° and Axis offset to 8 mm.',
        )
      if (active !== 'revolve') return tool('Revolve')
      return aim(['.context .primary'], 'Choose Revolve in the preview to turn the profile into a solid.')
    case 'fit':
      if (!ed.fitCheck) return project('Check interference')
      return aim(
        [field('Minimum clearance'), '=Check fit'],
        'Set Minimum clearance to 0.25 mm and choose Check fit.',
      )
    case 'split':
      if (!ed.section && base.hidden)
        return undo('Undo this split. Choose YZ, set the position to 0 mm and keep both sides.')
      if (!ed.section) return section()
      if (!ed.section.split) return aim(['.split-open'], 'Choose Split body in Section view.')
      return aim(
        ['=YZ', field('Section position'), '=Create 2 bodies'],
        'Choose YZ, set the position to 0 mm and choose Create 2 bodies.',
      )
    case 'variables':
      if (ed.panel !== 'variables') return project('Variables')
      return aim(
        [
          field('Variable name 1'),
          field('Expression 1'),
          field('Dimension 1'),
          field('Formula 1'),
          '=Link dimension',
          '=Apply changes',
          '=Add variable',
        ],
        content.instruction,
      )
    case 'offset':
      if (ed.panel !== 'offset') return onFace(base, 'Offset')
      return aim([field('Offset distance'), '=Create offset'], 'Enter 4 mm and choose Create offset.')
  }
}
