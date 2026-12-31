import { closedAreas } from './sketchAreas.ts'
import { regionAt } from './regions.ts'
import { initialRepeat, repeatCurves, type Repeat } from './sketchPattern.ts'
import * as K from './sketch.ts'
import { type NewConstraint } from './constraints.ts'
// Interactive state for the dedicated path workspace. Only complete geometry is
// placed in Drawing. A first tap, hover or half-finished arc never changes a file.
import {
  line,
  circle,
  rectangle,
  arcThrough,
  arcFrom,
  tangentAt,
  polar,
  distance,
  startOf,
  endOf,
  lengthOf,
  pointAt,
  featureCurves,
  type Curve,
  type Pt,
} from './sketchTools.ts'
import { isGuide, LIMIT, names, validSketch, type WireSketch } from './pathTypes.ts'
import { ellipseArcs, ownerOf, splineArcs } from './smooth.ts'
import { textCurves, textOf, type Text } from './lettering.ts'
import { compose, FONTS, type Wording } from './fonts.ts'
import { round, type Feature } from './model.ts'
import { dimension } from './dimension.ts'

export type PenTool =
  'select' | 'line' | 'circle' | 'arc' | 'tangent' | 'spline' | 'ellipse' | 'rect' | 'text' | 'trim' | 'extend'
export type PenEvents = {
  save: (item: WireSketch) => void
  refresh: () => void
  pickArea?: (item: WireSketch, at: Pt) => boolean
  warn: (s: string) => void
}
export class PathUI {
  item: WireSketch
  events: PenEvents
  mode: PenTool = 'line'
  guide = false
  chain: Pt[] = []
  mid?: Pt
  hover?: Pt
  picked: string[] = []
  multi = false
  rules = true
  showDimensions = true
  drag?: { base: WireSketch; hit: K.Hit; from: Pt }
  get data() {
    return this.item.sketch || K.add(K.newSketch(), this.item.curves, { rules: false })
  }
  get selection() {
    return this.item.curves.findIndex((c) => textOf(c.id) === this.picked[0])
  }
  /** The curve that is selected, as the sketch has it. A spline is one, however many arcs it is drawn with. */
  get entity() {
    return this.selected && this.data.curves[this.picked[0]]
  }
  get point() {
    return this.data.points[this.picked[0]]
  }
  get active() {
    return this.picked.length > 0
  }
  selectedStart?: Pt
  shift = false
  /** What was typed while a curve is being drawn: 60, 3/8in or, for a rectangle, 60x40. */
  typed = ''
  /** The pointer itself while it is only held by the grid. The grid would tilt a typed line. */
  pointer?: Pt
  /** The curves of the last finished step. */
  recent: string[] = []
  /** How new text looks: like the last one. */
  style: Omit<Wording, 'text'> = {
    font: FONTS[0].key,
    size: 10,
    turn: 0,
    align: 'left',
    level: 'line',
    gap: 0,
  }
  /** A text that was just placed. Its words are selected in the panel, so that typing replaces them. */
  fresh = ''
  /** What new text would look like at the pointer. */
  sample?: Text
  /** Letters that the font of the last text does not have. */
  missing: string[] = []
  /** The selected text as it is being written: the sketch from before, and what it should say. All of it is one step. */
  private writing?: { base: WireSketch; id: string; want: Wording }
  private turns = 0
  /** With a real keyboard the hints mention typing. */
  keys = typeof matchMedia === 'function' && matchMedia('(any-pointer: fine)').matches
  constructor(item: WireSketch, events: PenEvents) {
    this.item = item
    this.events = events
    if (item.curves.length) this.mode = 'select'
  }
  get drawing() {
    return !['trim', 'extend', 'select'].includes(this.mode)
  }
  get from() {
    return this.chain.at(-1)
  }
  get selected() {
    return this.item.curves[this.selection]
  }
  get previous() {
    return this.item.curves.at(-1)
  }
  get hint() {
    switch (this.mode) {
      case 'trim':
        return 'Tap the piece to remove between crossings.'
      case 'extend':
        return 'Tap near the end to extend to the next curve.'
      case 'select':
        return this.entity?.kind === 'spline'
          ? 'Drag its points to change the shape.'
          : this.entity?.kind === 'text'
            ? 'Drag the text to move it. Its point can be tied to other points.'
            : this.selected
              ? 'Change dimensions or delete the selected curve.'
              : 'Tap a curve to inspect or edit it.'
      case 'rect':
        return this.from
          ? 'Tap the opposite corner' + (this.keys ? ' or type a size such as 60x40.' : '.')
          : 'Tap the first corner or drag a rectangle.'
      case 'circle':
        return this.from
          ? 'Tap the circumference' + (this.keys ? ' or type a diameter.' : '.')
          : 'Tap the center or drag a circle.'
      case 'spline':
        return !this.from
          ? 'Tap the points the curve should run through.'
          : this.chain.length < 2
            ? 'Tap the next point.'
            : 'Keep tapping. Close at the first point, or tap the last one again to end.'
      case 'text':
        return 'Tap where the text should stand. A corner, a center or the middle of a line will hold it.'
      case 'ellipse':
        return !this.from
          ? 'Tap the center of the ellipse.'
          : !this.mid
            ? 'Tap the end of one half' + (this.keys ? ' or type its length, such as 60 or 60x40.' : '.')
            : 'Move out to set the other half and tap' + (this.keys ? ', or type its length.' : '.')
      case 'arc':
        return !this.from
          ? 'Tap the arc start point.'
          : !this.mid
            ? 'Tap a point on the arc.'
            : 'Tap the arc end point.'
      case 'tangent':
        return this.from
          ? 'Tap the end of the tangent arc' + (this.keys ? ' or type a radius.' : '.')
          : 'Tap the end of a line or arc to continue it.'
      default:
        return this.from
          ? (this.keys ? 'Tap the next point or type a length. ' : 'Keep drawing. ') +
              'Close at the first point or end the chain.'
          : 'Tap a start point or drag to draw a line.'
    }
  }
  repeat?: Repeat
  get previewRepeat() {
    return this.repeat && repeatCurves(this.item, this.picked, this.repeat)
  }
  startRepeat() {
    this.repeat = initialRepeat(
      !this.item.curves.some((c) => this.picked.includes(c.id!) && !this.item.guides.includes(c.id!)),
    )
    this.events.refresh()
  }
  cancelRepeat() {
    this.repeat = undefined
    this.events.refresh()
  }
  commitRepeat() {
    const plan = this.previewRepeat
    if (!plan || plan.error) return
    const data = this.data
    const next = K.repeat(data, plan.ids, plan.places)
    if (next === data) return this.events.warn('The copy coincides with existing curves. Adjust the position.')
    if (this.accept(next)) {
      this.reset()
      this.events.refresh()
    }
  }
  reset() {
    this.keepText()
    this.fresh = ''
    this.repeat = undefined
    this.typed = ''
    this.recent = []
    this.hover = this.mid = undefined
    this.chain = []
    this.picked = []
    this.selectedStart = undefined
    this.drag = undefined
  }
  /** The words of the selected text as they are being written, which can be nothing for a moment. */
  get wording(): Wording | undefined {
    const c = this.entity
    return c?.kind === 'text' ? (this.writing?.want ?? c.words) : undefined
  }
  /** Put a new text where the finger was. Its words come from the panel. */
  private async write(p: Pt) {
    const turn = ++this.turns
    try {
      const { words } = await compose({ ...this.style, text: 'Text' })
      if (turn !== this.turns || this.mode !== 'text') return
      if (!this.put(K.addText(this.data, p, words, { rules: this.rules }))) return
      const [id] = this.recent
      this.mode = 'select'
      this.recent = []
      this.picked = [id]
      this.fresh = id
    } catch (e) {
      this.events.warn((e as Error).message)
    }
    this.events.refresh()
  }
  /**
   * Change the selected text. It shows at once. keep: also save it, as one step with all changes since the last time.
   * Without it a pause in typing would be a step of its own.
   */
  async setText(change: Partial<Wording>, keep = false) {
    const id = this.picked[0],
      c = this.entity
    if (c?.kind !== 'text') return
    const w = (this.writing ??= { base: this.item, id, want: c.words }),
      turn = ++this.turns
    w.want = { ...w.want, ...change }
    this.events.refresh()
    try {
      const { words, missing } = await compose(w.want, c.words)
      if (turn !== this.turns || this.writing !== w) return
      this.missing = missing
      const next = K.setText(this.data, id, words)
      if (next !== this.data) this.item = { ...this.item, sketch: next, curves: K.curves(next) }
      const { text: _, ...style } = w.want
      this.style = { ...style, flip: undefined, turn: 0 }
      this.sample = undefined
      if (keep) this.keepText()
    } catch (e) {
      if (turn === this.turns) {
        w.want = c.words
        this.events.warn((e as Error).message)
      }
    }
    this.events.refresh()
  }
  /** Save what was written as one step. Text without a letter in it goes. */
  keepText() {
    const w = this.writing
    if (!w) return
    this.writing = undefined
    this.turns++
    const now = this.data,
      empty = !w.want.text.trim()
    this.item = w.base
    if (empty && this.picked[0] === w.id) this.picked = []
    const next = empty ? K.erase(now, [w.id]) : now
    if (next !== w.base.sketch) this.accept(next)
  }
  /** Outlines of new text at the pointer. The font for them is loaded when the tool is chosen. */
  ghost(p: Pt): Curve[] {
    return this.sample ? textCurves('t', this.sample, p) : []
  }
  private async prepare() {
    const { style } = this
    try {
      const { words } = await compose({ ...style, text: 'Text' })
      if (this.mode !== 'text' || this.style !== style) return
      this.sample = words
      this.events.refresh()
    } catch {
      // The font will be missed when the text is placed, and then it says so.
    }
  }
  /** What is still open is kept when it ends. Whatever ends it, another tool or leaving the sketch, comes through here. */
  finish() {
    this.keepText()
    const chain = this.chain
    if (this.mode !== 'spline' || chain.length < 2) return
    this.chain = []
    this.put(K.addSpline(this.data, chain, { rules: this.rules }))
  }
  stop() {
    this.finish()
    this.reset()
    this.events.refresh()
  }
  choose(mode: PenTool) {
    this.finish()
    const connected = (m: PenTool) => ['line', 'arc', 'tangent'].includes(m)
    if (!connected(mode) || !connected(this.mode)) this.reset()
    this.mode = mode
    this.typed = ''
    this.recent = []
    this.mid = undefined
    this.hover = undefined
    if (mode === 'text') void this.prepare()
    this.events.refresh()
  }
  /** Whether two sizes can be typed at once, such as 60x40. */
  get pair() {
    return this.mode === 'rect' || (this.mode === 'ellipse' && !this.mid)
  }
  /** The typed sizes in mm. undefined while they make no sense yet. */
  get sizes() {
    const parts = this.typed.split('x').filter((s) => s.trim())
    const sizes = parts.map((s) => dimension(s))
    const fits = sizes.length > 0 && sizes.length <= (this.pair ? 2 : 1)
    return fits && sizes.every((n) => n >= 0.001 && n <= 10000) ? sizes : undefined
  }
  /** Moves a point so that the curve from the last one gets the typed size. The pointer keeps the direction. */
  aim(p: Pt): Pt {
    const a = this.from,
      n = this.sizes
    if (!a || !n) return p
    // Still on the start: to the right.
    if (distance(p, a) < 1e-6) p = [a[0] + 1, a[1]]
    else if ((this.mode === 'line' || (this.mode === 'ellipse' && !this.mid)) && this.pointer) p = this.pointer
    if (this.mode === 'ellipse' && this.mid) {
      // Straight across the half that is there, on the side of the pointer.
      const [x, y] = [this.mid[0] - a[0], this.mid[1] - a[1]],
        k = ((x * (p[1] - a[1]) - y * (p[0] - a[0]) < 0 ? -1 : 1) * n[0]) / 2 / Math.hypot(x, y)
      return [a[0] - y * k, a[1] + x * k]
    }
    let dx = p[0] - a[0],
      dy = p[1] - a[1]
    if (p === this.pointer) {
      // Within about 8 degrees a line drawn by eye is meant straight up or across.
      if (Math.abs(dy) < Math.abs(dx) * 0.14) dy = 0
      else if (Math.abs(dx) < Math.abs(dy) * 0.14) dx = 0
    }
    const d = Math.hypot(dx, dy)
    if (this.mode === 'rect') {
      const depth = n[1] ?? (Math.abs(dy) || n[0])
      return [a[0] + (dx < 0 ? -n[0] : n[0]), a[1] + (dy < 0 ? -depth : depth)]
    }
    let scale = n[0] / d
    if (this.mode === 'circle' || this.mode === 'ellipse') scale /= 2
    if (this.mode === 'tangent') {
      // Scaling about the start keeps the bend and changes only its radius.
      const [bend] = this.next(p)
      if (bend?.kind !== 'arc') return p
      scale = n[0] / bend.r
    }
    return d < 1e-9 ? p : [a[0] + dx * scale, a[1] + dy * scale]
  }
  /** Takes a key while a curve is being drawn. false leaves it to the shortcuts. */
  entry(key: string): boolean {
    const a = this.from
    if (!this.drawing || !a || ['arc', 'spline', 'text'].includes(this.mode)) return false
    if (!this.typed && !/^[0-9.,]$/.test(key)) return false
    if (key === 'Escape') this.typed = ''
    else if (key === 'Backspace') this.typed = this.typed.slice(0, -1)
    else if (key === 'Enter') {
      const { hover, pointer } = this
      if (this.sizes && hover) {
        this.hit(hover, 1)
        // The next line already follows the pointer, though it has not moved.
        if (this.from) Object.assign(this, { hover, pointer })
      } else this.events.warn('Enter a size such as 60' + (this.pair ? ' or 60x40.' : ' or 3/8 in.'))
    } else {
      const k = key === 'Tab' || key === ' ' ? 'x' : key.toLowerCase()
      if (!/^[0-9.,()+*/"cmftinx-]$/.test(k)) return false
      const second = k === 'x' && (!this.pair || this.typed.includes('x'))
      this.hover ??= a
      if (this.typed.length < 24 && !second) this.typed += k
    }
    this.events.refresh()
    return true
  }
  /** A number right after drawing something means its size. */
  pickRecent(key: string) {
    if (!this.drawing || this.from || !/^[0-9.,]$/.test(key)) return false
    const id = this.recent.find((k) => this.item.curves.some((c) => textOf(c.id) === k))
    if (!id || !K.sizeOf(this.data, id)) return false
    this.mode = 'select'
    this.picked = [id]
    this.recent = []
    return true
  }
  save(patch: Partial<WireSketch>) {
    const next = { ...this.item, ...patch }
    const ids = names(next.curves)
    next.guides = next.guides.filter((s) => ids.has(s))
    if (!validSketch(next)) {
      this.events.warn('Use nonzero curves within the workspace. A sketch holds up to ' + LIMIT + ' curves.')
      return false
    }
    this.item = next
    this.events.save(next)
    return true
  }
  accept(sketch: K.SketchDoc, guide = false) {
    if (sketch === this.item.sketch) return false
    const curves = K.curves(sketch)
    const guides = this.item.guides.slice()
    const had = this.data.curves
    if (guide) guides.push(...Object.keys(sketch.curves).filter((k) => !had[k]))
    const ok = this.save({ sketch, curves, guides })
    if (ok) this.picked = this.picked.filter((id) => sketch.points[id] || sketch.curves[id])
    return ok
  }
  /** Save a sketch with something new in it. */
  private put(next: K.SketchDoc) {
    const { curves } = this.data
    if (next === this.data || Object.keys(next.curves).every((k) => curves[k])) {
      this.events.warn('This curve already exists or is too small.')
      return false
    }
    const drawn = Object.keys(next.curves).filter((k) => !curves[k])
    const ok = this.accept(next, this.guide)
    this.recent = ok ? drawn : []
    return ok
  }
  extendWith(cs: Curve[], guide = this.guide, sizes: number[] = []) {
    if (!cs.length || cs.some((c) => lengthOf(c) < 0.001)) {
      this.events.warn('Choose distinct points at least 0.001 mm apart.')
      return false
    }
    const data = this.data
    let next = K.add(data, cs, { rules: this.rules })
    const drawn = K.curves(next).filter((c) => !data.curves[textOf(c.id)])
    // A typed size is meant to stay, like one typed into its field.
    if (this.rules)
      sizes.forEach((n, i) => {
        const r = drawn[i] && K.setSize(next, drawn[i].id!, n)
        if (r?.ok) next = r.sketch
      })
    if (next === data) {
      this.events.warn('This curve already exists or is too small.')
      return false
    }
    const ok = this.accept(next, guide)
    this.recent = ok ? [...names(drawn)] : []
    return ok
  }
  project(f: Feature) {
    this.reset()
    this.extendWith(featureCurves(f))
    this.recent = []
  }
  /** What trimming would take away here, or extending would add. */
  edit(p: Pt, reach: number): Curve[] {
    if (this.mode === 'trim') return K.trimPieces(this.data, p, reach)
    const more = this.mode === 'extend' && K.extendPiece(this.data, p, reach)
    return more ? [more] : []
  }
  tangent() {
    const p = this.from
    if (!p) return
    return K.headingAt(this.data, p)
  }
  next(p: Pt, a = this.from): Curve[] {
    if (!a || distance(a, p) < 0.0001) return []
    if (this.mode === 'rect') return rectangle(a, p)
    if (this.mode === 'circle') return [circle(a, distance(a, p))]
    if (this.mode === 'arc' && this.mid) return [arcThrough(a, this.mid, p)]
    if (this.mode === 'spline') {
      const points = this.chain.length ? this.chain : [a],
        closed = points.length > 2 && distance(p, points[0]) < 1e-6
      return splineArcs({ points: closed ? points : [...points, p], closed }, 's')
    }
    if (this.mode === 'ellipse' && this.mid) return ellipseArcs(a, this.mid, K.otherAxis(a, this.mid, p), 'e')
    if (this.mode === 'tangent') {
      const dir = this.tangent()
      return dir ? [arcFrom(a, dir, p)] : []
    }
    return [line(a, p)]
  }
  /** Where the last tap was, before snapping, and when. */
  private last?: { at: Pt; time: number }
  /** A second tap in the same place ends a chain, even where the grid would hold it a step further on. */
  private twice(at: Pt | undefined, reach: number) {
    const { last } = this,
      time = performance.now()
    this.last = at && { at, time }
    if (!at || !last) return false
    // Without a hurry it has to be right on the point, or on the place that was tapped for it.
    const near = time - last.time < 450 ? reach : reach / 2,
      end = this.chain.at(-1)
    return distance(at, last.at) < near || (!!end && distance(at, end) < near)
  }
  /**
   * Give the interior of a small closed profile its own touch target. A full
   * finger radius can cover an entire triangle. Keep the wide hit tolerance
   * outside profiles, on open chains, and when selecting multiple lines.
   */
  private pick(p: Pt, reach: number, moving = false): K.Hit | undefined {
    const data = this.data
    // A sketch tap on ink selects the editable word and its type controls.
    // After Done, the same tap in the model pulls all letters together.
    const ink = K.textAt(data,p)
    if (ink && !moving) return {kind:'curve',id:ink}
    if (!this.multi && this.events.pickArea) {
      const area = regionAt(closedAreas(this.item), p)
      if (area) {
        const [x0, y0, x1, y1] = area.box
        const perimeter = [area.outer,...area.holes].reduce((sum,loop)=>sum+loop.reduce((n,c)=>n+lengthOf(c),0),0)
        // Narrow rings have a big bounding box but little room between rims.
        const edgeReach = Math.min(reach * 0.4, (x1 - x0) * 0.13, (y1 - y0) * 0.13, .64*area.area/perimeter)
        // A tap at the center of a circle should lift it. Preserve center
        // drags and give its actual rim and any lines inside it precedence.
        if (moving || K.curveAt(data, p, edgeReach)) {
          const near = K.under(data, p, edgeReach)
          if (near && near.kind !== 'area') return near
        }
        return { kind: 'area', id: area.id }
      }
    }
    return K.under(data, p, reach)
  }
  /** p: the point after snapping. tapped: where the finger really was. */
  hit(p: Pt, reach: number, tapped?: Pt) {
    this.keepText()
    const twice = this.twice(tapped, reach)
    if (twice && ['line', 'tangent', 'spline'].includes(this.mode) && this.chain.length > 1) return this.stop()
    // Coordinates from the panel come with a tiny reach and are taken as they are.
    const sizes = reach > 0.001 ? this.sizes : undefined
    if (sizes) p = this.aim(p)
    this.typed = ''
    this.hover = this.pointer = undefined
    if (this.repeat) {
      if (this.repeat.mode === 'polar') {
        this.repeat = { ...this.repeat, x: round(p[0]), y: round(p[1]) }
      } else if (this.repeat.mode === 'mirror') {
        const hit = K.under(this.data, p, reach)
        const c = hit && this.item.curves.find((c) => c.id === hit.id)
        if (c?.kind !== 'line') return this.events.warn('Tap the middle of a straight line.')
        this.repeat = { ...this.repeat, axis: c.id! }
      }
      this.events.refresh()
      return
    }
    if (this.mode === 'select') {
      const hit = this.pick(p, reach)
      if (!this.multi && hit?.kind === 'area' && this.events.pickArea?.(this.item, p)) return
      if (!hit || hit.kind === 'area') this.picked = []
      else if (!this.multi) this.picked = [hit.id]
      else
        this.picked = this.picked.includes(hit.id)
          ? this.picked.filter((k) => k !== hit.id)
          : [...this.picked, hit.id]
      this.events.refresh()
      return
    }
    if (!this.drawing) {
      const data = this.data,
        id = K.curveAt(data, p, reach)
      const next = this.mode === 'trim' ? K.trimAt(data, p, reach) : K.extendAt(data, p, reach)
      if (!id || next === data)
        return this.events.warn(
          this.mode === 'trim' ? 'Tap closer to a curve.' : 'No crossing ahead. Tap closer to a free end.',
        )
      this.accept(next, this.item.guides.includes(id))
      return
    }
    if (this.mode === 'text') return void this.write(p)
    if (!this.from) {
      this.chain = [p]
      if (this.mode === 'tangent' && !this.tangent()) {
        this.chain = []
        return this.events.warn('Choose a line or arc endpoint.')
      }
      this.events.refresh()
      return
    }
    if (this.mode === 'spline') {
      // Tapping the last point again ends it, tapping the first one closes it.
      if (distance(p, this.from) < 0.001) return this.stop()
      const closed = this.chain.length > 2 && distance(p, this.chain[0]) < 1e-6
      if (!closed) this.chain = [...this.chain, p]
      else if (this.put(K.addSpline(this.data, this.chain, { rules: this.rules, closed }))) this.chain = []
      this.events.refresh()
      return
    }
    if (distance(p, this.from) < 0.001) return this.events.warn('Pick another point.')
    if (this.mode === 'ellipse') return this.oval(p, sizes)
    if (this.mode === 'arc' && !this.mid) {
      this.mid = p
      this.events.refresh()
      return
    }
    const next = this.next(p)
    if ((this.mode === 'arc' || this.mode === 'tangent') && next[0]?.kind !== 'arc')
      return this.events.warn('Move off the straight line to form an arc.')
    if (!this.extendWith(next, this.guide, sizes)) return
    this.mid = undefined
    const closed = distance(p, this.chain[0]) < 1e-6
    if (closed && this.mode === 'line' && this.chain.length >= 3 && !this.guide) this.mode = 'select'
    if (this.mode === 'circle' || this.mode === 'rect' || closed) this.chain = []
    else this.chain = [...this.chain, p]
    this.events.refresh()
  }
  /** The end of the first half of an ellipse, then how wide it is across. Two typed sizes do both. */
  private oval(p: Pt, sizes?: number[]) {
    const center = this.from!,
      tip = this.mid ?? p
    if (!this.mid && sizes?.length !== 2) {
      this.mid = p
      this.events.refresh()
      return
    }
    const other = this.mid ? K.otherAxis(center, tip, p) : sizes![1] / 2
    if (other < 0.001) return this.events.warn('Move away from the line to give the ellipse a width.')
    if (!this.put(K.addEllipse(this.data, center, tip, other, { rules: this.rules }))) return
    // Typed sizes are meant to stay.
    const id = this.recent[0],
      { recent } = this
    if (this.rules && sizes?.length === 2 && this.data.curves[id]?.kind === 'ellipse') {
      const long = K.setLong(this.data, id, sizes[0]),
        both = long.ok ? K.setSize(long.sketch, id, sizes[1]) : long
      if (both.ok) this.accept(both.sketch)
      this.recent = recent
    }
    this.mid = undefined
    this.chain = []
    this.events.refresh()
  }
  undoPoint() {
    this.keepText()
    if (this.mid) {
      this.mid = undefined
      this.events.refresh()
      return true
    }
    if (this.chain.length === 1) {
      this.stop()
      return true
    }
    // The points of a spline are not saved one by one.
    if (this.mode === 'spline' && this.chain.length) {
      this.chain = this.chain.slice(0, -1)
      this.events.refresh()
      return true
    }
    return false
  }
  /** One more point where the selected spline has the most room for it. It is selected, ready to be dragged. */
  addPoint() {
    const id = this.picked[0],
      c = this.entity
    if (c?.kind !== 'spline') return
    const arcs = this.item.curves.filter((k) => ownerOf(k.id) === id),
      data = this.data,
      points = c.via.map((k) => data.points[k])
    // Halfway along its longest stretch, measured on the arcs.
    let best: Pt | undefined,
      most = 0,
      from = 0
    const long = arcs.map(lengthOf),
      ends = arcs.map((_, i) => long.slice(0, i + 1).reduce((s, l) => s + l, 0))
    arcs.forEach((a, i) => {
      if (i < arcs.length - 1 && !points.some((p) => distance(p, endOf(a)) < 1e-6)) return
      const middle = (from + ends[i]) / 2,
        k = ends.findIndex((l) => l >= middle)
      if (ends[i] - from > most) {
        most = ends[i] - from
        best = pointAt(arcs[k], 1 - (ends[k] - middle) / long[k])
      }
      from = ends[i]
    })
    const next = best && K.addPoint(data, id, best)
    if (!next?.point) return this.events.warn('There is no room for another point.')
    if (this.accept(next.sketch)) this.picked = [next.point]
    this.events.refresh()
  }
  remove() {
    if (this.point) {
      const next = K.dropPoint(this.data, this.picked[0])
      if (!next) return this.events.warn('This point holds a curve. Select the curve to delete it.')
      this.reset()
      this.accept(next)
      return
    }
    if (!this.selected) return
    const next = K.erase(this.data, this.picked)
    this.reset()
    this.accept(next)
  }
  construction() {
    const id = this.selected && this.picked[0]
    if (!id) {
      this.guide = !this.guide
      this.events.refresh()
      return
    }
    const guides = this.item.guides
    this.save({ guides: guides.includes(id) ? guides.filter((x) => x !== id) : [...guides, id] })
  }
  change(result: K.Change) {
    if (!result.ok) return this.events.warn(result.message || 'These constraints conflict.')
    this.accept(result.sketch)
  }
  size(value: number) {
    this.change(K.setSize(this.data, this.picked[0], value))
  }
  /** One of the two widths of the selected ellipse. */
  axis(which: 'long' | 'other', value: number) {
    const id = this.picked[0]
    this.change(which === 'long' ? K.setLong(this.data, id, value) : K.setSize(this.data, id, value))
  }
  constrain(rule: NewConstraint) {
    this.change(K.constrain(this.data, rule))
  }
  release(id: string) {
    this.accept(K.unconstrain(this.data, id))
  }
  dimension(id: string, value: number) {
    this.change(K.setDimension(this.data, id, value))
  }
  setPoint(p: Pt) {
    const k = this.picked[0]
    if (this.data.points[k]) {
      const moved = K.dragPoint(this.data, k, p)
      if (distance(moved.points[k], p) > 0.0005)
        return this.events.warn('The active constraints prevent this position.')
      this.accept(K.land(moved, k))
    }
  }
  round(r: number) {
    const k = this.picked[0],
      data = this.data
    const next = K.roundCorner(data, k, r)
    if (next === data) return this.events.warn('This corner has no room for that radius.')
    this.reset()
    this.accept(next)
  }
  startDrag(from: Pt, reach: number) {
    this.keepText()
    if (this.mode !== 'select' || this.multi || this.repeat) return
    const hit = this.pick(from, reach, true)
    if (hit && hit.kind !== 'area') this.drag = { base: this.item, hit, from }
  }
  dragTo(p: Pt, grid: number, reach: number) {
    const d = this.drag
    if (!d) return
    const data = this.data
    const { id, kind } = d.hit
    let to: Pt = grid ? [round(Math.round(p[0] / grid) * grid), round(Math.round(p[1] / grid) * grid)] : p
    if (kind === 'point' && reach > 0) {
      const found = Object.entries(data.points)
        .filter(([k]) => k !== id)
        .map(([, q]) => q)
        .filter((q) => distance(p, q) < reach)
        .sort((a, b) => distance(a, p) - distance(b, p))[0]
      if (found) to = found
    }
    const next = kind === 'point' ? K.dragPoint(data, id, to) : K.dragCurve(data, id, d.from, to)
    d.from = to
    this.item = { ...this.item, sketch: next, curves: K.curves(next) }
    this.picked = [id]
  }
  endDrag(commit: boolean) {
    const d = this.drag
    if (!d) return
    this.drag = undefined
    const current = this.data
    this.item = d.base
    if (commit) {
      this.accept(d.hit.kind === 'point' ? K.land(current, d.hit.id) : current)
      this.events.refresh()
    }
  }
}
