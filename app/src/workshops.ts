import type { Brush } from './sculpt/brush.ts'
import type { Drawing, Feature } from './model.ts'

// Short, open-ended revisions of an existing design. The three demos and these
// briefs use the same editing tools as a blank project. They do not add credit
// to an unrelated course, and the feedback follows the current undo state.
export const demonstrations = [
  {
    id: 'controller',
    title: 'Raise a dial',
    tool: 'Extrude',
    goal: 'Increase the dial from 10 to 12 mm. Will the shallow grips follow it?',
    result: 'The grips move up by 2 mm while the housing stays put. Undo once and compare.',
  },
  {
    id: 'watch',
    title: 'Resize a watch index',
    tool: 'Variables',
    goal: 'Change IndexWidth to 1.35 mm. Count the kinds of features that update.',
    result: 'The 13 hour markers and their 13 inserts resize. Each insert keeps a 0.24 mm border on each side.',
  },
  {
    id: 'v8',
    title: 'Find a piston',
    tool: 'Section',
    goal: 'Choose Measure, open Section view and set XZ at Y = −69 mm. Look through the bore.',
    result: 'The plane crosses piston B1. Choose Face plane, then close Section. The engine is still whole.',
  },
] as const

export const workshops = [
  {
    id: 'dial',
    title: 'Fit a larger shaft',
    tool: 'Variables',
    focus: 'stem',
    goal: 'Replace a 30 mm shaft with a 36 mm one. Keep a 0.25 mm gap on each side of both bores.',
    predict: 'What bore diameter will the new shaft need?',
    edit: 'Set Shaft to 36 mm. Keep Gap at 0.25 mm and choose Apply changes.',
    result: 'Both bores are 36.5 mm. The shaft is 36 mm across.',
    explain:
      'Bore = Shaft + 2 × Gap. The plate opening and bearing ring use the same expression. The indicator is independent.',
    verify:
      'Open Design review. Look for changes to the plate, bearing and dial. Check the diameter of each bore and explain why the inlay can stay as it was.',
    challenge: 'If you change the radial gap to 0.4 mm, predict both bore diameters before you rebuild.',
  },
  {
    id: 'flange',
    title: 'Rework a bolt circle',
    tool: 'Variables',
    focus: 'flange',
    goal: 'Lay out eight countersunk holes evenly around a replaceable bushing. Increase the pitch diameter to 84 mm.',
    predict: 'How far should you turn between two neighboring holes?',
    edit: 'Set Bolts to 8 and Pitch to 84 mm. Choose Apply changes.',
    result: 'Eight holes share an 84 mm pitch circle. The flange is 108 mm wide.',
    explain:
      'One full turn divided by eight is 45°. The outside diameter follows Pitch + 24, so each center stays 12 mm from the edge.',
    verify:
      'Inspect the part from the top. The countersink diameter is 12 mm. Subtract its 6 mm radius from the 12 mm center margin to find the remaining material.',
    challenge:
      'Try a different pitch. Which dimensions change and which stay fixed? Record the margin in your review.',
  },
  {
    id: 'tray',
    title: 'Resize a two-bin tray',
    tool: 'Variables',
    focus: 'left',
    goal: 'Make room for two wider tools. Each removable cup needs 57 mm of inside width and a 3 mm wall.',
    predict: 'How many side gaps contribute to the outside width of the tray?',
    edit: 'Set Inside to 57 mm and Wall to 3 mm. Keep Gap at 0.6 mm. Choose Apply changes.',
    result: 'The tray is 133.8 × 70.2 mm. Cup centers sit at X = −31.8 and +31.8 mm.',
    explain:
      'Each cup is 63 mm wide. Two cups plus three gaps plus two tray walls give 126 + 1.8 + 6 = 133.8 mm.',
    verify:
      'Check both positions, then use Check interference. Floor contact is intentional. Explain why overlapping material at a side wall would be different.',
    challenge:
      'Find an inside width that keeps the whole tray under 120 mm. Leave the walls and gaps unchanged.',
  },
  {
    id: 'lamp',
    title: 'Reshape a lampshade',
    tool: 'Edit loft',
    focus: 'shade',
    goal: 'Make the upper curve fuller while keeping the foot, stem and overall shade height.',
    predict: 'Which section controls the shoulder just below the top?',
    edit: 'Choose Section 4 at 36 mm. Change Diameter from 78 to 90 mm and choose Update loft.',
    result: 'Section 4 is 90 mm across. All six sections remain and the shade is 46 mm tall.',
    explain:
      'A loft connects profiles at different heights. Moving the side of one profile changes the curve on both sides of it.',
    verify:
      'Rotate to a side view. Undo and redo the change. Confirm that the base and top diameters stay at 110 and 18 mm. This is a shape study.',
    challenge: 'Compare a smooth and a ruled version. Which surface gives the silhouette you intended?',
  },
  {
    id: 'pebble',
    title: 'Sculpt a handheld grip',
    tool: 'Sculpt',
    focus: 'shell',
    goal: 'Shape the speaker shell with a brush while keeping the grille, knob and their pockets independent.',
    predict: 'Which parts should stay the same when the grip changes?',
    edit: 'Turn on X mirror. Use Raise along one side, then Smooth the ridge. Choose Apply sculpt.',
    result: 'The shell surface changed. The separate grille, control and pocket features remain.',
    explain:
      'The brush changes a layer on the shell. Applying the sculpt rebuilds both pocket cuts. The grille and knob are still separate solids.',
    verify:
      'Choose Check fit in Sculpt to inspect both pockets. Compare the other bodies in Design review. Save a .planetopart file to keep sculpting. Use STL or 3MF for mesh output.',
    challenge:
      'Use Protect areas → Protect openings to mask the pockets. Compare two brush sizes. How do grip and clearance change?',
  },
] as const
export type Workshop = (typeof workshops)[number]
export type WorkshopSession = { id: Workshop['id']; grips?: WeakMap<NonNullable<Feature['mesh']>, number> }

// Associate only this exercise's progress with its immutable mesh in memory.
// Undo/redo selects the right progress, even after leaving and reopening Sculpt.
export function gripStep(step: number, stroke?: Brush) {
  if (!stroke || stroke.mask || stroke.mirror !== 'x') return step
  return step === 0 && stroke.mode === 'raise' ? 1 : step === 1 && stroke.mode === 'smooth' ? 2 : step
}
export function gripProgress(session: WorkshopSession, mesh: Feature['mesh']) {
  return mesh ? (session.grips?.get(mesh) ?? 0) : 0
}
export function rememberGrip(session: WorkshopSession, mesh: Feature['mesh'], step: number) {
  if (!mesh || session.id !== 'pebble') return
  session.grips ??= new WeakMap()
  session.grips.set(mesh, step)
}
export function workshopCheck(session: WorkshopSession, doc: Drawing) {
  const visible = doc.features.filter((f) => !f.hidden && f.h > 0)
  const features = new Map(visible.map((f) => [f.id, f]))
  const body = (id: string) => features.get(id)?.op === 'new'
  const field = (id: string) => features.get(id)
  const near = (n: number | undefined, target: number) => n !== undefined && Math.abs(n - target) < 0.0005
  const link = (id: string, field: string) =>
    doc.parameters?.links.some((b) => b.target === 'part:' + id + ':' + field)
  const hole = (id: string, root: string) => field(id)?.op === 'cut' && field(id)?.body === root
  switch (session.id) {
    case 'dial':
      return (
        ['base', 'ring', 'stem', 'index'].every(body) &&
        near(field('stem')?.w, 36) &&
        hole('fit', 'ring') &&
        hole('socket', 'base') &&
        ['fit', 'socket'].every((id) => near(field(id)?.w, 36.5) && link(id, 'w'))
      )
    case 'flange': {
      const ring = field('pitch')?.pattern
      return (
        body('flange') &&
        body('bushing') &&
        near(field('flange')?.w, 108) &&
        hole('pitch', 'flange') &&
        ring?.count === 8 &&
        near(ring.diameter, 84) &&
        field('pitch')?.drill?.style === 'sink'
      )
    }
    case 'tray':
      return (
        ['tray', 'left', 'right'].every((id) => body(id) && near(field(id)?.shell?.wall, 3)) &&
        near(field('tray')?.w, 133.8) &&
        near(field('tray')?.d, 70.2) &&
        near(field('left')?.x, -31.8) &&
        near(field('right')?.x, 31.8) &&
        ['left', 'right'].every((id) => near(field(id)?.w, 63) && near(field(id)?.d, 63))
      )
    case 'lamp': {
      const rows = field('shade')?.loft?.sections
      return (
        ['foot', 'stem', 'shade'].every(body) &&
        rows?.length === 6 &&
        near(rows[3].w, 90) &&
        near(rows[3].z, 36) &&
        rows[3].shape === 'circle' &&
        near(rows[5].z, 46) &&
        near(rows[5].w, 18) &&
        near(rows[0].w, 110)
      )
    }
    case 'pebble': {
      const mesh = field('shell')?.mesh
      return !!(
        body('shell') &&
        body('grille') &&
        body('control') &&
        hole('speakerSeat', 'shell') &&
        hole('knobSeat', 'shell') &&
        gripProgress(session, mesh) === 2
      )
    }
  }
}
