import type { Cue } from './lessonGuide'
import { ed } from './store'
import { watchDialogCue } from './watchDialog'
import { nearWatch, seeds, watchDone, watchPart, watchProfiles } from './watchModel.ts'
import { watchSteps, type WatchStep } from './watchSteps.ts'

const field = (name: string) => '[aria-label="' + name + '"]'
const dot = (n: number) => '[data-target="' + n + '"] > circle:first-of-type'
const hint = '.coach [aria-label="Step hint"]'
const aim = (targets: string[], text: string, tag?: string): Cue => ({ targets, text, tag })
const close = () => aim(['[title="Close sidebar"]'], 'Close the sidebar to return to the toolkit.')
const undo = () =>
  aim(
    ['[title="Undo"]', hint],
    'Choose Undo to correct the last edit. Step hint also lets you restart this step in a copy.',
  )
const tool = (name: string, text: string) =>
  ed.compact && ed.sideOpen ? close() : aim(['.toolbar [data-help-tool="' + name + '"]'], text)
const properties = (targets: string[], text: string, tag?: string) =>
  ed.sideOpen
    ? aim(targets, text, tag)
    : aim(
        [ed.compact ? '[title="Items and properties"]' : '[title="Open sidebar"]'],
        ed.compact ? 'Open Items and properties using the layers icon.' : 'Open the sidebar to see Properties.',
      )
const amount = (value: number, text: string) =>
  ed.compact && ed.sideOpen
    ? close()
    : aim(['.context ' + field('Tool amount'), field('Handle dimension')], text, value + ' mm')

export function watchCue(task: WatchStep): Cue {
  if (ed.panel === 'pattern' || ed.panel === 'transform')
    return watchDialogCue(task) ?? aim(['.dialog [title="Close"]'], 'Close this panel to continue.')
  if (ed.panel) return aim(['.dialog [title="Close"]'], 'Close this panel to return to the watch.')
  const f = watchPart(task, ed.doc),
    profile = watchProfiles[task]
  const active = ed.tool
  if (profile && !f) {
    const previous = watchSteps[watchSteps.findIndex((row) => row.id === task) - 1]
    if (previous && !watchDone(previous.id, ed.doc)) return undo()
    const round = profile.shape === 'circle'
    const name = round ? 'Circle' : 'Rectangle'
    const target = profile.from ? watchPart(profile.from, ed.doc)?.name : undefined
    const plane = target
      ? profile.bottom
        ? 'the pocket floor'
        : 'the top of ' + target
      : profile.plane === 'yz'
        ? 'the YZ plane'
        : 'the XY plane'
    if (active !== profile.shape)
      return tool(name, 'Choose ' + name + ' in the toolkit to sketch on ' + plane + '.')
    if (ed.compact && ed.sideOpen) return close()
    if (
      ed.workplane !== (profile.plane ?? 'xy') ||
      (profile.from && ed.face?.of !== watchPart(profile.from, ed.doc)?.id)
    )
      return tool(name, 'Choose ' + name + ' again to return to ' + plane + '.')
    if (ed.stage?.startPoint)
      return aim(
        [dot(2)],
        round
          ? 'Tap dot 2 for a ' + profile.w + ' mm diameter.'
          : 'Tap dot 2 for the opposite corner of the ' + profile.w + ' × ' + profile.d + ' mm rectangle.',
        round ? 'Rim' : 'Second corner',
      )
    return aim(
      [dot(1)],
      round
        ? 'Tap dot 1 for the center, then dot 2 for the rim.'
        : 'Tap dot 1 to place the first corner of the rectangle.',
      round ? 'Center' : 'First corner',
    )
  }
  const pattern = task in seeds
  const source =
    pattern && !(task === 'watch-reflect' && ed.fs.length === 91)
      ? watchPart(seeds[task as keyof typeof seeds], ed.doc)
      : f
  if (!source) return undo()
  if (pattern && f && !(task === 'watch-reflect' && ed.fs.length < 92)) return undo()
  if (ed.sel?.id !== source.id || ed.selectedBody) {
    return properties(
      ['.entry[data-item-id="' + source.id + '"]'],
      'Select ' + source.name + ' in Items to continue.',
    )
  }
  if (pattern) {
    const mode = task === 'watch-hole-row' ? 'Linear' : task.startsWith('watch-reflect') ? 'Mirror' : 'Circular'
    const part =
      task === 'watch-reflect'
        ? ed.fs.length === 89
          ? 'upper right lug'
          : ed.fs.length === 90
            ? 'upper right lug again'
            : 'upper left lug'
        : source.name
    return properties(
      ['[title="Pattern or mirror"]'],
      'Open Pattern or mirror for the ' + part + '. Choose ' + mode + '.',
    )
  }
  if (!f) return undo()
  if (task === 'watch-chamfer') {
    if (active !== 'chamfer') return tool('Chamfer', 'Choose Chamfer in the toolkit to bevel the case.')
    if (ed.compact && ed.sideOpen) return close()
    if (f.rim !== 'top')
      return aim(['.context ' + field('Finish edges')], 'Set the edge selection to Top.', 'Top')
    if (nearWatch(f.size, 0.8)) return undo()
    return { ...amount(0.8, 'Top is selected. Enter 0.8 mm in the Chamfer field and confirm.'), rim: 'housing' }
  }
  if (task === 'watch-paint')
    return properties(
      ['.colors ' + field('Midnight blue')],
      'In Body color, choose Midnight blue or another color that contrasts with the case.',
    )
  if (task === 'watch-hour-angle' || task === 'watch-minute-angle') {
    if (!ed.panel && (!nearWatch(f.rotation, 0) || !nearWatch(f.x, 0) || !nearWatch(f.y, f.d / 2)))
      return aim(
        ['[title="Undo"]', hint],
        'Undo the last move before entering the distances again. The hand should start at twelve.',
      )

    if (ed.compact && ed.sideOpen) return close()
    if (active !== 'move')
      return tool(
        'Move',
        'Choose Move in the toolkit to turn the ' + (task === 'watch-hour-angle' ? 'short' : 'long') + ' hand.',
      )
    if (!ed.whole) return aim([field('Move scope')], 'Set the move scope to Body.')
    return aim(
      ['[title="Move or copy bodies"]'],
      'Choose By value to move and rotate the hand around the center pin.',
    )
  }
  if (task === 'watch-raise')
    return active !== 'extrude'
      ? tool('Extrude', 'Choose Extrude in the toolkit to raise the selected circle.')
      : amount(6, 'Enter 6 mm in Height and confirm to raise the case.')
  if (!profile) return undo()
  const { x, y, w, d, h, z, op, shape } = profile
  if (
    f.shape !== shape ||
    f.hidden ||
    f.mesh ||
    f !== ed.fs.at(-1) ||
    (f.plane ?? 'xy') !== (profile.plane ?? 'xy')
  )
    return undo()
  if (!nearWatch(f.x, x) || !nearWatch(f.y, y) || !nearWatch(f.w, w) || !nearWatch(f.d, d))
    return aim(
      ['[title="Undo"]', hint],
      'Undo this sketch and use both numbered dots for the exact size and position.',
    )
  if (task === 'watch-outline') return undo()
  if (
    !nearWatch(f.h, h) ||
    (op === 'cut' && (f.op !== 'cut' || !!profile.through !== !!f.through)) ||
    (op === 'new' && f.op !== 'new')
  ) {
    if (active !== 'extrude')
      return tool(
        'Extrude',
        'Choose Extrude in the toolkit for the selected ' + (shape === 'circle' ? 'circle' : 'rectangle') + '.',
      )
    if (ed.compact && ed.sideOpen) return close()
    const type = '.context ' + field('Extrusion type')
    if (op === 'cut') {
      if (!f.support) return undo()
      if (profile.through)
        return aim(
          [type],
          'Open the extrusion menu and choose Through all to cut through this part.',
          'Through all',
        )
      if (f.through) return aim(['[title="Set a finite depth"]'], 'Choose Set depth to make a shallow pocket.')
      if (f.op === 'cut') return amount(2, 'Set Depth to 2 mm and confirm.')
      return amount(-2, 'Enter −2 mm in Height and confirm to cut a pocket into the case.')
    }
    if (op === 'new' && f.op !== 'new')
      return f.support
        ? aim([type], 'Change Union to New body so the part stays separate.', 'New body')
        : undo()
    return amount(h, 'Enter ' + h + ' mm in Height and confirm.')
  }
  if (!nearWatch(f.z, z))
    return properties(
      ['.position-fields:not([open]) > summary', field('Base offset')],
      'Expand Position and set Base offset to ' + z + ' mm.',
      z + ' mm',
    )
  if (op === 'join' && f.op !== 'join')
    return properties([field('Operation')], 'Set Operation to Union to join the lug to the case.', 'Union')
  if (op === 'join' && f.body !== ed.fs[0]?.id)
    return properties([field('Target')], 'Choose the case as the target for Union.')
  if (task === 'watch-strap' && !nearWatch(f.radius, 1.5))
    return properties([field('Corner radius')], 'Set Corner radius to 1.5 mm to round the strap.', '1.5 mm')
  return undo()
}
