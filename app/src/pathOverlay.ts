import { labels, otherAxis, textAt } from './sketch.ts'
import { endsOf, isSmooth, pointsOf } from './constraints.ts'
import { inChain, ownerOf, splineArcs } from './smooth.ts'
import { frameOf, textOf } from './lettering.ts'
import { pointsOn } from './paths.ts'
import { distance, startOf, endOf, lengthOf, type Curve, type Pt, type Snap } from './sketchTools.ts'
import type { PathUI } from './pathUI.ts'
import type { WireSketch } from './pathTypes.ts'
import { closedAreas } from './sketchAreas.ts'
import { round, type Plane } from './model.ts'

/** What a sketch looked like last time. While only the pointer moves, it is the same picture again. */
const kept = new WeakMap<WireSketch, Map<string, { view: string; html: string }>>()
function still(s: WireSketch, part: string, view: string, make: () => string) {
  const own = kept.get(s) ?? new Map<string, { view: string; html: string }>()
  kept.set(s, own)
  const last = own.get(part)
  if (last?.view === view) return last.html
  const html = make()
  own.set(part, { view, html })
  return html
}
const inText = (c: Curve) => textOf(c.id) !== ownerOf(c.id)
/** With more points than this only those are shown that have room, and more of them on the way in. */
const MANY = 300

/** The arcs of a spline as one stroke, so that it has no seams and its dashes are even. So is the outline of a letter. */
function strokes(curves: Curve[]): Curve[][] {
  const out: Curve[][] = []
  for (const c of curves) {
    const last = out.at(-1)
    const on =
      last &&
      (inText(c)
        ? textOf(last[0].id) === textOf(c.id)
        : inChain(c.id) && ownerOf(last[0].id) === ownerOf(c.id))
    if (on && distance(endOf(last.at(-1)!), startOf(c)) < 0.01) last.push(c)
    else out.push([c])
  }
  return out
}
// Paths are displayed as an SVG drawing layer. All coordinates and labels
// here are derived from validated geometry, never names supplied by a file.
export function pathOverlay(
  paths: WireSketch[],
  ui: PathUI | undefined,
  scale: number,
  reach: number,
  project: (p: Pt, level: number, plane: Plane) => Pt,
  caption: (p: Pt, text: string) => string,
  snap?: Snap,
  selectable?: (s: WireSketch) => boolean,
  hovered?: { id: string; index: number },
) {
  let html = ''
  const rows = ui
    ? [...paths.filter((p) => p.id !== ui.item.id && !p.hidden && p.plane === ui.item.plane), ui.item]
    : paths.filter((p) => !p.hidden)
  for (const s of rows) {
    const active = ui?.item === s
    const at = (p: Pt) => project(p, s.level, s.plane)
    const stroke = (pts: Pt[], color: string, width: number, dash = false) =>
      '<polyline points="' +
      pts
        .map((p) =>
          at(p)
            .map((n) => Math.round(n * 10) / 10)
            .join(','),
        )
        .join(' ') +
      '" fill="none" stroke="' +
      color +
      '" stroke-width="' +
      width +
      '" stroke-linejoin="round" stroke-linecap="round"' +
      (dash ? ' stroke-dasharray="6 5"' : '') +
      '/>'
    const pin = (pt: Pt, r = 3, fill = 'white') => {
      const [x, y] = at(pt)
      return (
        '<circle cx="' +
        x +
        '" cy="' +
        y +
        '" r="' +
        r +
        '" fill="' +
        fill +
        '" stroke="#2458da" stroke-width="1.6"/>'
      )
    }
    const draw = (list: Curve | Curve[], color: string, width: number, dash = false) =>
      stroke(
        [list].flat().flatMap((c) => pointsOn(c, 0.35 / scale)),
        color,
        width,
        dash,
      )
    const guides = new Set(s.guides)
    const corners: Pt[] = [
      [0, 0],
      [1000, 0],
      [0, 1000],
      [1000, 1000],
    ]
    const view = [
      active,
      scale,
      active && ui.picked.join(),
      !active && !!selectable?.(s),
      hovered?.id === s.id ? hovered.index : -1,
      ...corners.flatMap(at).map((n) => n.toFixed(3)),
    ].join(' ')
    html += '<g data-guide="wire" opacity="' + (active ? 1 : ui ? '0.4' : '.88') + '">'
    html += still(s, 'lines', view, () => {
      let html = ''
      if (active || (!ui && selectable?.(s))) {
        const ring = (loop: Curve[]) =>
          'M' +
          loop
            .flatMap((c) => pointsOn(c, 0.35 / scale))
            .map((p) =>
              at(p)
                .map((n) => Math.round(n * 10) / 10)
                .join(' '),
            )
            .join('L') +
          'Z'
        for (const [i, a] of closedAreas(s).entries()) {
          const ink = s.sketch && textAt(s.sketch, a.inside)
          html +=
            '<path data-area="' +
            (ink ? 'text' : 'closed') +
            '" d="' +
            [a.outer, ...a.holes].map(ring).join('') +
            '" fill="#2666ff" fill-opacity="' +
            (hovered?.id === s.id && hovered.index === i
              ? '.56'
              : ink
                ? '.36'
                : a.holes.length
                  ? '.42'
                  : active ? '.32' : '.26') +
            '" fill-rule="evenodd"/>'
        }
      }
      for (const list of strokes(s.curves)) {
        const name = textOf(list[0].id),
          selected = active && ui.picked.includes(name),
          guide = guides.has(name),
          // Letters are fine work. A bold line around them would cover the ink.
          fine = inText(list[0]) ? 0.6 : 1
        if (selected && fine === 1) html += draw(list, '#ffffff', 7)
        html += draw(
          list,
          selected ? '#1c60fe' : guide ? '#7c89a5' : active ? '#173e88' : '#2876cf',
          (selected ? (fine < 1 ? 3 : 4) : active ? 2.25 : 1.9) * fine,
          guide,
        )
      }
      return html
    })
    if (active) {
      const plan = ui.previewRepeat
      if (plan) {
        html += '<g data-guide="copies">'
        for (const list of strokes(plan.copies)) html += draw(list, '#098e75', 2.6, true)
        if (plan.center) html += pin(plan.center, 6, '#35e0b3')
        if (plan.axis) html += draw(plan.axis, '#ed7142', 3, true)
        html += '</g>'
      }
      html += still(s, 'points', view, () => {
        const used = new Set<string>(),
          crowded = Object.keys(ui.data.points).length > MANY
        const show = (p: Pt, r = 3) => {
          const k = (crowded ? at(p).map((n) => Math.round(n / 10)) : p.map(round)).join(',')
          if (used.has(k)) return ''
          used.add(k)
          return pin(p, r)
        }
        let html = ''
        // A spline shows the points it was drawn through, an ellipse its center and its tip. Many of them, as an outline
        // moved outwards has, only show once it is selected.
        for (const [id, c] of Object.entries(ui.data.curves)) {
          const chosen = ui.picked.includes(id)
          if (!isSmooth(c)) continue
          const ends = endsOf(c),
            few = chosen || !(c.kind === 'spline' ? c.via.length > 24 : crowded)
          for (const k of few ? pointsOf(c) : ends)
            html += show(ui.data.points[k], ends.includes(k) || c.kind === 'spline' ? 3 : 2.5)
        }
        for (const c of s.curves) {
          if (inChain(c.id) || inText(c)) continue
          if (c.kind !== 'circle') html += show(startOf(c)) + show(endOf(c))
          if (c.kind !== 'line' && (!crowded || ui.picked.includes(c.id!))) html += pin(c.c, 2.5)
        }
        return html
      })
      for (const id of ui.picked) {
        const point = ui.data.points[id],
          text = ui.data.curves[id]
        if (point) html += pin(point, 6, '#3572ff')
        if (text?.kind !== 'text') continue
        const o = ui.data.points[text.at],
          frame = frameOf(text.words, o)
        html += stroke([...frame, frame[0]], '#6186ef', 1, true) + pin(o, 5, '#ceecff')
      }
      if (ui.showDimensions && ui.item.sketch && ui.item.sketch.constraints.length <= 250) {
        for (const d of labels(ui.item.sketch)) {
          const [x, y] = at(d.at)
          html += caption(
            [x + d.out[0] * 24, y - d.out[1] * 24],
            (d.type === 'diameter' ? 'Ø ' : d.type === 'radius' ? 'R ' : '') +
              round(d.value) +
              (d.type === 'angle' ? '°' : ' mm'),
          )
        }
      }
      const p = ui.hover && ui.aim(ui.hover),
        from = ui.from || ui.selectedStart
      // Without a pointer that moves, as on a phone, the spline so far has to show by itself.
      if (ui.mode === 'spline' && ui.chain.length > 1 && !p)
        for (const list of strokes(splineArcs({ points: ui.chain }, 's')))
          html += draw(list, '#2866fc', 2.4, ui.guide)
      if (ui.mode === 'spline') for (const q of ui.chain) html += pin(q, 4)
      if (ui.mid) html += pin(ui.mid, 4)
      if (from) html += pin(from, 5, '#ceecff')
      if (p && ui.mode === 'text') {
        for (const list of strokes(ui.ghost(p))) html += draw(list, '#2866fc', 1.6)
        html += pin(p, 5, snap && snap.kind !== 'free' ? '#72e3bc' : 'white')
      } else if (p && ui.drawing) {
        const next = ui.next(p, from)
        const hint = []
        for (const list of strokes(next)) html += draw(list, '#2866fc', 2.4, ui.guide)
        if (ui.mid && from)
          html += stroke(ui.mode === 'ellipse' ? [from, ui.mid] : [from, ui.mid, p], '#6186ef', 1, true)
        if (ui.typed)
          hint.push(
            (ui.mode === 'circle' ? 'Ø ' : ui.mode === 'tangent' ? 'R ' : '') +
              ui.typed.replaceAll('"', '″').replaceAll('x', ' × ') +
              (/[a-w″]$/.test(ui.typed) ? '' : ' mm') +
              ' ↵',
          )
        else if (next.length) {
          if (ui.mode === 'spline') hint.push(ui.chain.length + 1 + ' points')
          else if (ui.mode === 'ellipse' && from) {
            // From tip to tip, as it is typed.
            const across = ui.mid ? round(2 * otherAxis(from, ui.mid, p)) + ' mm across' : ''
            hint.push(across || round(2 * lengthOf(next[0])) + ' mm')
          } else if (ui.mode === 'rect' && from)
            hint.push(round(Math.abs(p[0] - from[0])) + ' × ' + round(Math.abs(p[1] - from[1])) + ' mm')
          else
            hint.push(
              next[0].kind === 'line' ? round(lengthOf(next[0])) + ' mm' : 'R ' + round(next[0].r) + ' mm',
            )
        }
        if (snap && !ui.typed) for (const line of snap.guides) html += stroke(line, '#25987e', 1.4, true)
        if (snap?.label && snap.kind !== 'grid' && !ui.typed) hint.push(snap.label)
        html += pin(p, 5, snap && snap.kind !== 'free' ? '#72e3bc' : 'white')
        const [x, y] = at(p)
        if (hint.length) html += caption([x, y - 38], hint.join(' · '))
      } else if (p) {
        for (const list of strokes(ui.edit(p, reach)))
          html += draw(list, ui.mode === 'trim' ? '#ed5a45' : '#13b58a', 4)
      }
    }
    html += '</g>'
  }
  return html
}
