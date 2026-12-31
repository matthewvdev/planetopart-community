import { useLayoutEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { Vector3 } from 'three'
import { ed } from './store'
import { dimension } from './dimension'
import { isWatchStep } from './watchSteps'
import { watchDialogSatisfied } from './watchDialog'
import { dialOf, type Task } from './tutorialPart'
import type { Cue } from './lessonGuide'

type GuideTarget = Task | 'demo-controller' | 'demo-watch' | 'demo-v8'
type Box = { x: number; y: number; w: number; h: number }
type Anchor = { node: Element; key: string; box: Box; round: boolean }
const inside = (n: number, lo: number, hi: number) => Math.min(Math.max(n, lo), hi)
const write = (node: Element, key: string, value: string) => {
  if (node.getAttribute(key) !== value) node.setAttribute(key, value)
}
const css = (node: HTMLElement, key: string, value: number) => {
  const s = Math.round(value) + 'px'
  if (node.style.getPropertyValue(key) !== s) node.style.setProperty(key, s)
}
function candidates(key: string) {
  if (!key.startsWith('=') && !key.startsWith('~')) return Array.from(document.querySelectorAll(key))
  const label = key.slice(1)
  return Array.from(document.querySelectorAll('button,[role=button]')).filter((el) => {
    const value = (el.getAttribute('aria-label') || el.textContent || '').trim().replace(/\s+/g, ' ')
    return key.startsWith('~') ? value.startsWith(label) : value === label
  })
}
// Some practice dialogs own their pending values locally. Follow their visible
// controls while they are being edited, without committing anything on the user's behalf.
const goals: Partial<Record<GuideTarget, Record<string, number | string>>> = {
  'demo-watch': { 'Expression 2': 1.35 },
  'gears-start': { 'Driver teeth': 20 },
  'gears-driver': { 'Driver bore': 5 },
  'gears-driven': { 'Driven bore': 8 },
  'v8-bore': { 'Expression 1': 34 },
  'v8-ribs': { 'Expression 2': 2.5 },
  sweep: { 'Sweep width': 5 },
  loft: { 'Section profile': 'circle', 'Section diameter': 16, 'Section height': 24 },
  turn: { 'Sweep angle': 270, 'Axis offset': 8 },
  plane: { 'Plane angle': 25 },
  align: { 'Alignment gap': -36, Twist: 30 },
  split: { 'Section position': 0 },
  text: { 'Region height': 1 },
  fit: { 'Minimum clearance': 0.25 },
  art: { 'SVG thickness': 0.8 },
  spacing: { 'Center spacing': 55, 'Both diameters': 6.35 },
  offset: { 'Offset distance': 4 },
  variables: {
    'Variable name 1': 'pitch',
    'Expression 1': '15 mm',
    'Dimension 1': 'part:case:w',
    'Formula 1': 'pitch*7',
  },
}
function satisfied(node: Element, task: GuideTarget) {
  if (node.matches('[aria-pressed="true"]') && ['art', 'split', 'plane', 'spacing'].includes(task)) return true
  if (!(node instanceof HTMLInputElement || node instanceof HTMLSelectElement)) return false
  if (isWatchStep(task) && node.closest('.dialog.pattern,.dialog.transform'))
    return watchDialogSatisfied(task, node)
  const goal = goals[task]?.[node.getAttribute('aria-label') || '']
  if (goal === undefined) return false
  if ((task === 'spacing' || node.closest('.variable-row')) && typeof goal === 'number')
    return Math.abs(dimension(node.value) - goal) < 0.0005
  const clean = (x: string) => x.replace(/\s/g, '')
  const raw = clean(node.value)
  return typeof goal === 'number' ? raw !== '' && Math.abs(Number(raw) - goal) < 0.001 : raw === clean(goal)
}
// Bring a newly requested setting into view once. A landscape phone can
// show the Items list with only the first two Properties fields below it.
// Keep the page, camera and any subsequent manual scrolling untouched.
function revealSetting(el: Element) {
  const tray = el.closest('.tool-tray')
  if (tray) {
    const button = el.getBoundingClientRect(),
      box = tray.getBoundingClientRect()
    if (button.left < box.left + 3 || button.right > box.right - 3)
      tray.scrollLeft += (button.left + button.right - box.left - box.right) / 2
    if (button.top < box.top + 3 || button.bottom > box.bottom - 3)
      tray.scrollTop += (button.top + button.bottom - box.top - box.bottom) / 2
    return
  }
  if (
    !el.closest(
      'aside,.dialog,.hole-panel,.sweep-panel,.loft-panel,.path-panel,.section-panel,.plane-panel,.align-panel,.fit-panel',
    )
  )
    return
  for (let p = el.parentElement; p && p.id !== 'root'; p = p.parentElement) {
    if (p.scrollHeight <= p.clientHeight + 1 || !['auto', 'scroll'].includes(getComputedStyle(p).overflowY))
      continue
    const r = el.getBoundingClientRect(),
      area = p.getBoundingClientRect()
    if (r.top < area.top + 4 || r.bottom > area.bottom - 4)
      p.scrollTop += (r.top + r.bottom - area.top - area.bottom) * 0.5
  }
}
function locate(node: Element, key: string, task: GuideTarget): Anchor | undefined {
  if (
    !node.isConnected ||
    node.closest('[inert], [hidden]') ||
    node.matches(':disabled, [aria-disabled="true"]')
  )
    return
  if (task === 'variables') {
    const named = document.querySelector('[aria-label="Variable name 1"]')
    const linked = document.querySelector('[aria-label="Formula 1"]')
    if ((key === '=Link dimension' && (!named || linked)) || (key === '=Apply changes' && !linked)) return
  }
  if (satisfied(node, task)) return
  const control = node.closest('.number-box, .spacing-practice .art-size span') || node
  const r = control.getBoundingClientRect()
  if (r.width < 1 || r.height < 1) return
  const area = node.hasAttribute('data-area')
  const point = !!node.closest('[data-target]')
  let x = r.x + r.width / 2,
    y = r.y + r.height / 2
  if (area && node instanceof SVGGeometryElement) {
    // In the ring exercise the bounding-box center belongs to the inner disk.
    // Test the projected point against the actual even-odd fill, including holes.
    const matrix = node.getScreenCTM()?.inverse()
    if (!matrix) return
    const choices =
      task === 'ring'
        ? [
            [0.875, 0.5],
            [0.125, 0.5],
            [0.5, 0.125],
            [0.5, 0.875],
          ]
        : [
            [0.38, 0.52],
            [0.5, 0.5],
            [0.3, 0.5],
            [0.6, 0.5],
          ]
    const ok = choices.some(([a, b]) => {
      x = r.left + r.width * a
      y = r.top + r.height * b
      return node.isPointInFill(new DOMPoint(x, y).matrixTransform(matrix))
    })
    if (!ok) return
  }
  if (x < 1 || x >= innerWidth || y < 1 || y >= innerHeight) return
  const top = document.elementFromPoint(x, y)
  if (!top) return
  if (area || point) {
    if (!top.closest('.viewport') || top.closest('.floating,.context,.tool,.coach,.dialog,button,input,select'))
      return
  } else if (
    !control.contains(top) &&
    !top.contains(node) &&
    !node.parentElement?.closest('label')?.contains(top)
  )
    return
  if (getComputedStyle(node).visibility === 'hidden') return
  const round = point || area
  const w = round ? 30 : Math.min(r.width + 8, innerWidth - 8)
  const h = round ? 30 : r.height + 8
  return { node, key, box: { x, y, w, h }, round }
}

// Project the *real* top boundary through the same camera as the mesh. A
// bottom view should never get a through-the-body highlight on its far face.
function outline(rim: Cue['rim'], path: SVGPathElement, edge: HTMLElement) {
  const stage = ed.stage
  const part = rim === 'dial' ? dialOf(ed.doc) : ed.fs[0]
  if (!rim || !stage || !part || stage.el <= 0.08 || ed.panel || ed.path || part.hidden) {
    path.setAttribute('visibility', 'hidden')
    edge.hidden = true
    return
  }
  const rect = stage.canvas.getBoundingClientRect()
  if (!rect.width || !rect.height) return
  const radius = part.shape === 'circle' ? part.w / 2 : part.radius
  const a = part.w / 2 - radius,
    b = part.d / 2 - radius
  const z = part.z + part.h - Math.max(0, part.size) / 2
  // Follow the middle of the actual bevel. The secondary label points to
  // the nearest visible part of the rim rather than an arbitrary pixel.
  const r = Math.max(0, radius - (rim === 'dial' ? 0.28 : 0.5) * part.size)
  const screen = (x: number, y: number) => {
    const p = stage.screen(new Vector3(x + part.x, y + part.y, z))
    return [rect.left + p.x, rect.top + p.y]
  }
  const pts: number[][] = []
  for (let i = 0; i < 4; i++) {
    const cx = i === 0 || i === 3 ? a : -a,
      cy = i < 2 ? b : -b
    for (let j = 0; j <= 12; j++) {
      const angle = ((i + j / 12) * Math.PI) / 2
      pts.push(screen(cx + r * Math.cos(angle), cy + r * Math.sin(angle)))
    }
    pts.push(
      i === 0 ? screen(0, b + r) : i === 1 ? screen(-a - r, 0) : i === 2 ? screen(0, -b - r) : screen(a + r, 0),
    )
  }
  if (!pts.every((p) => p.every(Number.isFinite))) {
    edge.hidden = true
    path.setAttribute('visibility', 'hidden')
    return
  }
  // Keep the ring behind the active controls on short watch layouts.
  const overlap =
    ed.watchTask === 'watch-chamfer' &&
    ed.compact &&
    pts.some(([x, y]) => document.elementFromPoint(x, y)?.closest('.context,.view-actions'))
  const clipped =
    overlap ||
    pts.some(([x, y]) => x < rect.left + 2 || x > rect.right - 2 || y < rect.top + 2 || y > rect.bottom - 2)
  const front = pts.filter((_, i) => i % 14 === 13).sort((a, b) => b[1] - a[1])[0]
  const [x, y] = front
  const clear =
    !clipped &&
    y + 65 < rect.bottom &&
    x - 60 > rect.left &&
    x + 60 < rect.right &&
    document.elementFromPoint(x, y)?.closest('.viewport') &&
    !document.elementFromPoint(x, y)?.closest('.floating,.context')
  edge.hidden = !clear
  if (clear) {
    const caption = edge.querySelector('span')!
    const note =
      (rim === 'dial' ? 'Round' : 'Top rim') +
      (part.size > 0 && ed.watchTask !== 'watch-chamfer' ? ' · ' + Number(part.size.toFixed(2)) + ' mm' : '')
    if (caption.textContent !== note) caption.textContent = note
    css(edge, 'left', x)
    css(edge, 'top', y + 4)
  }
  write(path, 'visibility', clipped ? 'hidden' : 'visible')
  if (!clipped) write(path, 'd', 'M' + pts.map(([x, y]) => x.toFixed(1) + ',' + y.toFixed(1)).join('L') + 'Z')
}

function paint(anchor: Anchor, group: HTMLDivElement, label: HTMLSpanElement, tag?: string) {
  const { x, y, w, h } = anchor.box
  const inBar = !!anchor.node.closest('.coach,header,.sheet-top')
  const onLeft =
    (!!anchor.node.closest('.toolbar') && x < innerWidth / 3) || !!anchor.node.closest('#gizmo:not(.flip)')
  const room = {
    left: x - w / 2,
    right: innerWidth - x - w / 2,
    top: y - h / 2,
    bottom: innerHeight - y - h / 2,
  }
  // Leave both operations printed beside the grip legible. Point down to
  // adjacent loop shortcuts instead of placing an arrow over another choice.
  const grip = anchor.node.closest('#edge-grip')
  const wide = w > innerWidth * 0.64
  const edgeMenu = !!anchor.node.closest('.edge-group-menu')
  const preferRight = grip ? grip.classList.contains('left-label') : onLeft || x < innerWidth * 0.45
  const toolbarControl = anchor.node.closest('.tool-tray,.context,.colors')
  const order =
    toolbarControl && (ed.compact || !anchor.node.closest('.tool-tray'))
      ? ed.compact || anchor.node.closest('.colors')
        ? (['top', 'bottom', 'left', 'right'] as const)
        : (['bottom', 'top', 'left', 'right'] as const)
      : edgeMenu
        ? (['top', 'bottom', 'left', 'right'] as const)
        : inBar || wide
          ? (['bottom', 'top', 'left', 'right'] as const)
          : preferRight
            ? (['right', 'left', 'top', 'bottom'] as const)
            : (['left', 'right', 'bottom', 'top'] as const)
  write(group, 'data-wide', wide && !inBar ? 'yes' : 'no')
  const side = order.find((s) => room[s] >= 55) ?? order[0]
  write(group, 'data-direction', side)
  write(group, 'data-kind', anchor.round ? 'dot' : 'control')
  write(group, 'data-aim', anchor.key)
  css(group, 'left', inside(x, w / 2 + 3, innerWidth - w / 2 - 3))
  css(group, 'top', y)
  css(group, 'width', w)
  css(group, 'height', h)
  const spaced = side === 'left' || side === 'right'
  // A repeated measurement beside a form field would cover its printed
  // label. Keep the floating caption for targets out on the canvas.
  const canvasCue = anchor.round || !!anchor.node.closest('#gizmo,#edge-grip')
  const field = !canvasCue && anchor.node.matches('input,select,textarea')
  write(group, 'data-field', field ? 'yes' : 'no')
  const show =
    !!tag &&
    canvasCue &&
    spaced &&
    room[side] > 59 + (tag.length * 7.8 + 22) &&
    Math.min(y, innerHeight - y) > 24
  if (label.hidden === show) label.hidden = !show
  if (show && label.textContent !== tag) label.textContent = tag!
}
export function TutorialPointer({ cue, task }: { cue: Cue; task: GuideTarget }) {
  const ref = useRef<HTMLDivElement>(null)
  const focus = useRef<HTMLDivElement>(null)
  const tag = useRef<HTMLSpanElement>(null)
  const edge = useRef<HTMLDivElement>(null)
  const path = useRef<SVGPathElement>(null)
  const selectors = JSON.stringify(cue.targets)
  useLayoutEffect(() => {
    const root = ref.current!,
      group = focus.current!,
      badge = tag.current!,
      rim = edge.current!,
      stroke = path.current!
    const targets = JSON.parse(selectors) as string[]
    let frame = 0
    let idle = 0
    let sig = ''
    const revealed = new WeakSet<Element>()
    // Stay attached while zooming, scrolling a tool tray or showing the soft
    // keyboard. No React or drawing-state writes are made during these updates.
    const position = () => {
      frame = 0
      if (document.hidden) return
      const hidden = !!document.querySelector('.coach-pop,.dialog.learn,.command-dialog')
      if (root.hidden !== hidden) root.hidden = hidden
      if (hidden) return
      let target: Anchor | undefined
      for (const key of targets) {
        for (const node of candidates(key)) {
          if (!revealed.has(node) && node.getClientRects().length && !satisfied(node, task)) {
            revealed.add(node)
            revealSetting(node)
          }
          target = locate(node, key, task)
          if (target) break
        }
        if (target) break
      }
      if (group.hidden === !!target) group.hidden = !target
      if (target) {
        if (sig !== target.key) {
          sig = target.key
          group.getAnimations?.({ subtree: true }).forEach((a) => {
            if (a.playState !== 'idle') a.currentTime = 0
          })
        }
        paint(target, group, badge, cue.tag)
      }
      if (cue.rim) outline(cue.rim, stroke, rim)
    }
    const sync = () => {
      if (!frame) frame = requestAnimationFrame(position)
    }
    const delayed = () => {
      sync()
      clearTimeout(idle)
      idle = window.setTimeout(sync, 220)
    }
    // Finishing a label normally scrolls to the font picker. In the
    // engraving exercise the next tool sits below the type settings.
    const afterTyping = (event: Event) => {
      if (!(event.target instanceof Element) || !event.target.closest('.text-words')) return
      for (const node of candidates('=Extrude or engrave this text')) revealed.delete(node)
      delayed()
    }
    if (task === 'text') {
      window.addEventListener('click', afterTyping)
      window.addEventListener('focusout', afterTyping)
    }
    const watch = new MutationObserver(sync)
    const app = document.getElementById('root')
    if (app)
      watch.observe(app, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: [
          'class',
          'style',
          'd',
          'hidden',
          'transform',
          'open',
          'aria-expanded',
          'aria-pressed',
          'value',
          'disabled',
        ],
      })
    const resize = new ResizeObserver(sync)
    if (app) resize.observe(app)
    for (const event of [
      'resize',
      'scroll',
      'pointerup',
      'keyup',
      'input',
      'change',
      'transitionend',
      'visibilitychange',
    ])
      window.addEventListener(event, delayed, true)
    window.visualViewport?.addEventListener('resize', delayed)
    // The toolbar reveals its active tool during layout. Wait for that scroll
    // before bringing the next tool into view, especially on a phone.
    if (!targets.some((t) => t.includes('data-help-tool'))) position()
    delayed()
    return () => {
      window.removeEventListener('click', afterTyping)
      window.removeEventListener('focusout', afterTyping)
      watch.disconnect()
      resize.disconnect()
      for (const event of [
        'resize',
        'scroll',
        'pointerup',
        'keyup',
        'input',
        'change',
        'transitionend',
        'visibilitychange',
      ])
        window.removeEventListener(event, delayed, true)
      window.visualViewport?.removeEventListener('resize', delayed)
      cancelAnimationFrame(frame)
      clearTimeout(idle)
    }
  }, [task, selectors, cue.tag, cue.rim])
  return createPortal(
    <div className="lesson-pointer" aria-hidden="true" data-lesson-cue={task} ref={ref}>
      {cue.rim && (
        <>
          <svg className="lesson-rim">
            <path ref={path} fill="none" strokeLinejoin="round" visibility="hidden" />
          </svg>
          <div ref={edge} className="lesson-edge" hidden>
            <svg width="26" height="24" viewBox="0 0 26 24">
              <path d="M13 2L24 16H18V23H8V16H2Z" />
            </svg>
            <span />
          </div>
        </>
      )}
      <div ref={focus} className="lesson-anchor" hidden>
        <div className="lesson-arrow">
          <svg viewBox="0 0 42 32">
            <path d="M3 10.5H21V3L39 16L21 29V21.5H3Z" />
          </svg>
          <span ref={tag} hidden />
        </div>
      </div>
    </div>,
    document.body,
  )
}
