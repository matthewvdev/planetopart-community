import { seed, newForm } from './sculpt/surface.ts'
import { SculptBrush } from './sculpt/brush.ts'
import { gearPlan, defaultGear } from './gearPart.ts'
import { hardwarePlan, defaultHardware } from './hardware.ts'
import { base, expand, type Feature, type SolidMesh } from './model.ts'
import { exampleSolids } from './kernel.ts'
import { binFeatures } from './binPart.ts'
import { defaultBin, layoutBin } from './binLayout.ts'
import type { ViewSettings } from './illustrate.ts'
import type { DemoKind } from './toolCards.ts'

type Style = Partial<Omit<ViewSettings, 'width' | 'height'>>
type Frame = Style & { meshes: SolidMesh[] }
export interface ExamplePair {
  before?: Frame
  after?: Frame
}
const block: Feature = {
  ...base,
  id: 'sample',
  body: 'sample',
  name: 'Example',
  w: 28,
  d: 28,
  h: 28,
  radius: 0,
  rim: 'top',
  size: 0,
}
const plate: Feature = { ...block, w: 42, d: 28, h: 8, radius: 3 }
const peg: Feature = { ...block, id: 'plug', body: 'plug', shape: 'circle', w: 16, d: 16, h: 27 }
const hole = (x = 0, y = 0, d = 9): Feature => ({
  ...peg,
  x,
  y,
  w: d,
  d,
  h: 11,
  z: -1,
  op: 'cut',
  body: plate.id,
  id: 'bore' + x + '_' + y,
})
const solid = (fs: Feature[], style: Style = {}): Frame => ({ meshes: exampleSolids(expand(fs)), ...style })
function pair(
  first: Feature[],
  last: Feature[],
  left: Style = {},
  right: Style = {},
  lock = true,
): ExamplePair {
  const before = solid(first, left)
  const after = solid(last, right)
  if (lock) before.frame = after.frame = before.meshes.concat(after.meshes)
  return { before, after }
}
export function toolSample(kind: DemoKind, size = 5): ExamplePair {
  switch (kind) {
    case 'sculpt': {
      const body = seed('sphere', [34, 34, 34], 16)
      const part = () => newForm('Form', '#dc7348', body, [0, 0, 0])
      const first = part()
      const brush = new SculptBrush(body)
      for (let i = 0; i < 10; i++)
        brush.stamp(
          { mode: 'raise', mirror: 'x', strength: 0.9, radius: 11 },
          { point: [8, -4, 14 + i * 0.55], normal: [0.48, -0.23, 0.85], pressure: 1 },
        )
      const last = part()
      return pair([first], [last], { angle: 12, tilt: 22 }, { angle: 12, tilt: 22 })
    }
    case 'chamfer':
    case 'fillet':
      return pair([block], [{ ...block, finish: kind, size }], {}, { mark: 'rim' })
    case 'select':
      return pair([block], [block], {}, { mark: 'top' })
    case 'shell':
      return pair(
        [block],
        [{ ...block, shell: { wall: 3, open: 'top' } }],
        { tilt: 46 },
        { tilt: 46, mark: 'cut' },
      )
    case 'extrude':
      return pair([{ ...block, h: 0.12 }], [block], { mark: 'top' }, { mark: 'sides' })
    case 'press':
      return pair([{ ...block, h: 12 }], [{ ...block, h: 23 }], { mark: 'top' }, { mark: 'top' })
    case 'hole':
      return pair([plate], [plate, hole(0, 0, 14)], { tilt: 48 }, { mark: 'cut', tilt: 48 })
    case 'spacing':
      return pair(
        [plate, hole(-12), hole(2)],
        [plate, hole(-12), hole(12)],
        { tilt: 61 },
        { tilt: 61, focus: 'bore12_0' },
      )
    case 'pattern':
      return pair(
        [plate, hole(-13, -7, 7)],
        [plate, ...[-13, 13].flatMap((x) => [-7, 7].map((y) => hole(x, y, 7)))],
        { tilt: 50 },
        { tilt: 50, mark: 'cut' },
      )
    case 'trace':
      return { before: solid([plate, hole(0, 0, 12)], { mark: 'top', tilt: 46 }) }
    case 'recover':
      return pair(
        [plate, hole(-11), hole(11)],
        [plate, hole(-11), hole(11)],
        { tilt: 51 },
        { mark: 'cut', tilt: 51 },
      )
    case 'gears':
      return pair(
        gearPlan({ ...defaultGear, pair: false }).features,
        gearPlan(defaultGear).features,
        { tilt: 55 },
        { tilt: 55 },
        false,
      )
    case 'hardware': {
      const before = [{ ...plate, w: 22, d: 20 }, hole(0, 0, 4.5)]
      const screw = hardwarePlan({ ...defaultHardware, length: 12 }).features.map((f) => ({
        ...f,
        z: f.z + plate.h,
      }))
      return pair(before, [...before, ...screw], { tilt: 42 }, { tilt: 42 })
    }
    case 'bin': {
      const spec = defaultBin()
      return pair(
        binFeatures(layoutBin({ ...spec, rows: [{ widths: [null], depth: null }] })),
        binFeatures(layoutBin(spec)),
        { tilt: 51 },
        { tilt: 51 },
      )
    }
    case 'revolve':
      return { after: solid([{ ...block, w: 7, d: 21, revolve: { offset: 7, angle: 360 } }]) }
    case 'loft':
      return { after: solid([{ ...block, h: 23, draft: 16 }], { mark: 'sides' }) }
    case 'subtract':
    case 'union':
    case 'intersect':
    case 'interference': {
      const lower = { ...block, w: 32, h: 17 }
      const upper = { ...peg, x: 3, y: -8, w: 19, d: 19, h: 26, z: 4 }
      if (kind === 'interference')
        return pair(
          [lower, upper],
          [lower, { ...upper, op: 'intersect', body: lower.id }],
          { focus: 'plug' },
          { mark: 'all' },
        )
      const op = kind === 'subtract' ? 'cut' : kind === 'union' ? 'join' : 'intersect'
      return pair(
        [lower, upper],
        [lower, { ...upper, op, body: lower.id }],
        { focus: 'plug' },
        { mark: op === 'intersect' ? 'all' : 'cut' },
      )
    }
    case 'split':
      return pair(
        [block],
        [
          { ...block, w: 14, x: -9 },
          { ...block, id: 'right', body: 'right', w: 14, x: 9 },
        ],
        {},
        { focus: 'right' },
      )
    case 'move':
    case 'copy':
    case 'isolate':
    case 'align': {
      const a = { ...block, w: 18, d: 18, h: 18, x: -14 },
        b = { ...a, x: 14, body: 'other', id: 'other' }
      const straight = { angle: 20, tilt: 29 }
      if (kind === 'move') return pair([a], [b], straight, { ...straight, mark: 'all' })
      if (kind === 'isolate') return pair([a, b], [a], { ...straight, focus: a.id }, straight, false)
      if (kind === 'align')
        return pair([a, { ...b, y: 12 }], [a, b], { tilt: 65, angle: 0 }, { tilt: 65, angle: 0, focus: b.id })
      return pair([a], [a, b], straight, { ...straight, focus: b.id })
    }
    case 'seat':
      return pair(
        [plate, { ...peg, h: 14, z: 19 }],
        [plate, { ...peg, h: 14, z: 8 }],
        { focus: peg.id },
        { focus: peg.id },
      )
    case 'resize':
      return pair(
        [{ ...block, w: 20, h: 16 }],
        [{ ...block, w: 32, h: 16 }],
        { angle: 18 },
        { angle: 18, mark: 'sides' },
      )
    case 'section': {
      const inside = { ...block, shell: { wall: 4, open: 'top' as const } }
      return pair(
        [inside],
        [inside, { ...block, op: 'cut', id: 'slice', d: 18, y: -8, z: -2, h: 32 }],
        { tilt: 22 },
        { tilt: 22, focus: 'slice' },
      )
    }
    case 'fit': {
      const parts = [block, { ...peg, x: 44 }]
      return pair(parts, parts, { frame: exampleSolids([block]) }, { focus: peg.id }, false)
    }
    case 'home':
    case 'top':
    case 'bottom':
    case 'front':
    case 'back':
    case 'left':
    case 'right': {
      const part = [
        plate,
        hole(-12, 4, 8),
        { ...peg, op: 'join' as const, body: plate.id, x: 8, y: -4, w: 14, d: 14, z: 6, h: 17 },
      ]
      const views = {
        home: [35, 36],
        front: [0, 0],
        back: [180, 0],
        top: [0, 90],
        bottom: [0, -90],
        right: [90, 0],
        left: [-90, 0],
      }
      const [angle, tilt] = views[kind]
      return pair(part, part, kind === 'home' ? { angle: 0, tilt: 0 } : {}, { angle, tilt }, false)
    }
    case 'examples':
    case 'library':
    case 'lesson':
      return { after: solid([plate, hole(-11), hole(11)], { tilt: 51, mark: 'cut' }) }
    case 'focus':
      return pair(
        [plate, hole(0, 0, 13)],
        [plate, hole(0, 0, 13)],
        { mark: 'top' },
        { angle: 0, tilt: 90, mark: 'top' },
        false,
      )
    case 'open':
      return { after: solid([plate, hole(0, 0, 11)]) }
    case 'bounds':
    case 'sheet':
    case 'export':
      return { before: solid([plate, hole(0, 0, 11)]) }
    default:
      return {}
  }
}
