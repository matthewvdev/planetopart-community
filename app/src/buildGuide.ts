import type { Cue } from './lessonGuide'
import type { Feature } from './model.ts'
import { builds, buildDone, type BuildStep } from './guidedBuilds.ts'
import { ed } from './store'

const field = (name: string) => '[aria-label="' + name + '"]'
const aim = (targets: string[], text: string, tag?: string): Cue => ({ targets, text, tag })
const close = () => aim(['[title="Close sidebar"]'], 'Close the sidebar to return to the toolkit.')
const undo = () =>
  aim(
    ['[title="Undo"]', '.coach [aria-label="Step hint"]'],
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

function select(f: Feature) {
  return properties(
    ['.entry[data-item-id="' + f.id + '"]', '[title="Toggle children"]'],
    'Select ' + f.name + ' in Items. Expand the list if needed.',
  )
}

function amount(n: number, text: string) {
  return ed.compact && ed.sideOpen
    ? close()
    : aim(['.context ' + field('Tool amount'), field('Handle dimension')], text, n + ' mm')
}

function radius(n: number) {
  return properties([field('Corner radius')], 'In Properties, set Corner radius to ' + n + ' mm.', n + ' mm')
}

function holeCue(owner: Feature, tag: boolean) {
  const d = ed.holes
  if (!d)
    return tool(
      'Hole',
      ed.sel?.drill
        ? 'Choose Hole in the toolkit to edit the existing hole.'
        : 'Choose Hole in the toolkit to drill the ' + (tag ? 'tag.' : 'shoulder.'),
    )
  if (ed.compact && ed.sideOpen) return close()
  if (d.face.of !== owner.id || d.face.key !== 'top')
    return aim(['[title="Cancel hole"]'], 'Cancel this hole and select the top face.')
  if (d.circle) return aim(['=Individual'], 'Choose Individual for a single hole.')
  if (d.drill.style !== 'plain') return aim(['=Simple'], 'Choose Simple for a straight hole.')
  if (!d.through) return aim(['=Through'], 'Choose Through to cut all the way through the part.')
  const diameter = tag ? 6 : 12
  if (d.diameter !== diameter)
    return aim([field('Hole diameter')], 'Set Diameter to ' + diameter + ' mm.', diameter + ' mm')
  if (!d.centers.length)
    return aim(
      ['=At face center'],
      tag
        ? 'Keep Simple, 6 mm and Through. Choose At face center, then move the center left.'
        : 'Keep Through and choose At face center to line up the hole with the shoulder.',
    )
  if (d.centers.length > 1) return aim(['[title="Remove center"]'], 'Remove the extra centers. Keep one hole.')
  const x = tag ? -21 : 0
  const axis = d.centers[0][0] !== x ? 'X' : d.centers[0][1] !== 0 ? 'Y' : undefined
  if (axis) {
    const label = (d.fromCenter ? 'Offset ' : 'Center ') + axis
    const n = axis === 'X' ? x : 0
    return aim(
      [field((d.fromCenter ? 'Hole offset ' : 'Hole center ') + axis)],
      'Set ' + label + ' to ' + n + ' mm.' + (n ? ' This leaves 9 mm to the left end.' : ''),
      n + ' mm',
    )
  }
  return aim(
    ['.hole-panel .loft-apply .primary'],
    'Choose ' + (d.existing ? 'Update hole' : 'Cut hole') + ' to apply the through cut.',
  )
}

function sketchCue(root: Feature, pocket: boolean) {
  const name = pocket ? 'Rectangle' : 'Circle'
  if (ed.tool !== (pocket ? 'rect' : 'circle'))
    return tool(name, 'Choose ' + name + ' in the toolkit to sketch on the top face.')
  if (ed.compact && ed.sideOpen) return close()
  if (ed.face?.of !== root.id || ed.face.key !== 'top')
    return aim(['[title="Finish tool"]'], 'Close the tool and select the top of ' + root.name + '.')
  if (ed.stage?.startPoint)
    return aim(
      ['[data-target="2"] > circle:first-of-type'],
      pocket
        ? 'Tap dot 2 for the opposite corner of the 44 × 56 mm pocket.'
        : 'Tap dot 2 for a 26 mm diameter.',
      pocket ? 'Second corner' : 'Rim',
    )
  return aim(
    ['[data-target="1"] > circle:first-of-type'],
    pocket ? 'Tap dot 1 for the upper left corner.' : 'Tap dot 1 to center the circle on the flange.',
    pocket ? 'First corner' : 'Center',
  )
}

function gearCue(task: BuildStep) {
  if (ed.panel !== 'builder') return properties(['=Gear settings'], 'Open Gear settings in Properties.')
  const pair = task === 'gears-pair'
  const label =
    task === 'gears-start' ? 'Driver teeth' : task === 'gears-driver' ? 'Driver bore' : 'Driven bore'
  const value = task === 'gears-start' ? '20' : task === 'gears-driver' ? '5 mm' : '8 mm'
  return aim(
    [
      '.builder-tabs button:nth-child(2)[aria-pressed="false"]',
      '.mechanical .destination button:first-child[aria-pressed="false"]',
      ...(pair
        ? [
            '.mechanical .bin-shapes:not(.destination) button:nth-child(2)[aria-pressed="false"]',
            field('Set ratio 2 to 1') + '[aria-pressed="false"]',
          ]
        : [field(label)]),
      '=Update gears',
    ],
    pair
      ? 'Choose Gear pair, select 2∶1 and choose Update gears.'
      : 'Set ' + label + ' to ' + value + ', then choose Update gears.',
  )
}

// Only read the live editor state. Closing the sidebar, changing the selection,
// cancelling a hole or undoing a cut all bring the pointer back to the next tool.
export function buildCue(task: BuildStep): Cue {
  const gears = task.startsWith('gears-')
  if (ed.panel && !(gears && ed.panel === 'builder'))
    return aim(['.dialog [title="Close"]'], 'Close this panel to return to the lesson.')
  const [root, second, third] = ed.fs
  if (!root || root.hidden) return undo()
  // Do not loop on a correct field when a different edit changed the previous step.
  const steps = builds.find((course) => course.steps.some((step) => step === task))!.steps
  const previous = steps[steps.findIndex((step) => step === task) - 1]
  if (!ed.panel && previous && !buildDone(previous, ed.doc)) return undo()
  if (gears) {
    if (!ed.sel || ed.selectedBody) return select(root)
    return gearCue(task)
  }
  const hole = task === 'tag-hole' || task === 'spacer-bore'
  if (ed.holes && !hole) return aim(['[title="Cancel hole"]'], 'Cancel this hole to return to the model.')
  let target = root
  if (task === 'tray-left' || task === 'spacer-shoulder') target = second || root
  if (task === 'tray-right') target = third || second
  if (task === 'spacer-bevel' || task === 'spacer-bore') target = second
  if (hole) {
    const existing = task === 'tag-hole' ? second : third
    if (existing) {
      if (
        !existing.drill ||
        existing.on?.of !== target.id ||
        existing.on.key !== 'top' ||
        existing !== ed.fs.at(-1)
      )
        return undo()
      target = existing
    }
  }
  if (!target || target.hidden) return undo()
  if (!ed.holes && (ed.sel?.id !== target.id || ed.selection)) return select(target)
  switch (task) {
    case 'tag-start':
    case 'tray-start':
    case 'spacer-start': {
      if (ed.tool !== 'extrude') return tool('Extrude', 'Choose Extrude in the toolkit to raise the sketch.')
      const height = task === 'tag-start' ? 4 : task === 'tray-start' ? 20 : 5
      return amount(height, 'Enter ' + height + ' mm in Height and confirm.')
    }
    case 'tag-corners':
    case 'tray-corners':
      return radius(task === 'tag-corners' ? 9 : 8)
    case 'tag-hole':
    case 'spacer-bore':
      return holeCue(task === 'tag-hole' ? root : second, task === 'tag-hole')
    case 'tag-bevel':
    case 'spacer-bevel':
      if (ed.tool !== 'chamfer') return tool('Chamfer', 'Choose Chamfer in the toolkit to bevel the rim.')
      if (ed.compact && ed.sideOpen) return close()
      if (target.rim !== 'top')
        return aim(['.context ' + field('Finish edges')], 'Set the edges to Top.', 'Top')
      return amount(1, 'Keep Top selected. Enter 1 mm in Chamfer and confirm.')
    case 'tray-left':
    case 'spacer-shoulder': {
      const pocket = task === 'tray-left'
      if (!second) return sketchCue(root, pocket)
      if (
        third ||
        second.shape !== (pocket ? 'rect' : 'circle') ||
        second.x !== (pocket ? -24 : 0) ||
        second.y !== 0 ||
        second.w !== (pocket ? 44 : 26) ||
        second.d !== (pocket ? 56 : 26) ||
        second.support !== root.id
      )
        return undo()
      if (pocket && second.op === 'cut' && !second.through && second.h === 17) return radius(4)
      if (ed.tool !== 'extrude') return tool('Extrude', 'Choose Extrude to give the sketch depth.')
      if (ed.compact && ed.sideOpen) return close()
      if (second.through || second.op !== (pocket ? 'cut' : 'join')) {
        const op = pocket ? 'Subtract' : 'Union'
        return aim(['.context ' + field('Extrusion type')], 'Set the extrusion type to ' + op + '.', op)
      }
      return pocket
        ? amount(17, 'Set Depth to 17 mm to leave a 3 mm floor.')
        : amount(13, 'Keep Union and set Height to 13 mm.')
    }
    case 'tray-right':
      if (!third)
        return properties(
          ['.properties .actions button:nth-child(2)'],
          'Choose Duplicate in Properties to copy the left pocket.',
        )
      if (third.op !== 'cut' || ed.fs.length !== 3) return undo()
      if (third.y !== 0)
        return properties(
          ['.position-fields:not([open]) > summary', field('Vertical')],
          'In Position, set Vertical to 0 mm so the two pockets line up.',
          '0 mm',
        )
      if (third.x === 24) return undo()
      return properties(
        ['.position-fields:not([open]) > summary', field('Horizontal')],
        'Expand Position and set Horizontal to 24 mm to center the right pocket.',
        '24 mm',
      )
    default:
      return undo()
  }
}
