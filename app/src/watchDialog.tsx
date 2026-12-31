import type { ReactNode } from 'react'
import { dimension } from './dimension'
import type { Cue } from './lessonGuide'
import { ed } from './store'
import type { WatchStep } from './watchSteps'
import './watchDialog.css'

type Guide = {
  tab: 'linear' | 'circle' | 'mirror' | 'move'
  fields: Record<string, string | number | boolean>
  text: string
}

// Read-only goals. The normal dialogs own all pending edits, so closing a
// dialog or moving back to an earlier setting has the same effect as usual.
function guide(task: WatchStep): Guide | undefined {
  switch (task) {
    case 'watch-wheel-pattern':
    case 'watch-hours':
    case 'watch-minute-ring': {
      const count = task === 'watch-wheel-pattern' ? 6 : task === 'watch-hours' ? 12 : 60
      const cy = task === 'watch-wheel-pattern' ? -7.5 : 0
      return {
        tab: 'circle',
        fields: { count, cx: 0, cy, angle: 360, spin: true },
        text:
          'Choose Circular. Set Count to ' +
          count +
          ', Center X to 0 and Y to ' +
          (cy ? '−7.5' : '0') +
          ' mm. Keep Sweep at 360° and Rotate copies on. Choose Create copies.',
      }
    }
    case 'watch-hole-row':
      return {
        tab: 'linear',
        fields: { count: 3, spacing: 7, angle: -90, rows: 1 },
        text: 'Use Linear with Count 3 and one row. Set Spacing to 7 mm and Direction to −90° for a downward row. Choose Create copies.',
      }
    case 'watch-reflect':
    case 'watch-reflect-strap': {
      const first = task === 'watch-reflect' && ed.fs.length === 89
      const destination =
        task === 'watch-reflect-strap'
          ? 'the lower strap'
          : first
            ? 'the upper left lug'
            : ed.fs.length === 90
              ? 'the lower right lug'
              : 'the lower left lug'
      return {
        tab: 'mirror',
        fields: { axis: first ? 'yz' : 'xz', offset: 0 },
        text:
          'Choose Mirror, then ' +
          (first ? 'Vertical line' : 'Horizontal line') +
          '. Set the offset to 0 mm. Choose Create copies to make ' +
          destination +
          '.',
      }
    }
    case 'watch-hour-angle':
    case 'watch-minute-angle': {
      const hour = task === 'watch-hour-angle'
      return {
        tab: 'move',
        fields: {
          'Move X': hour ? -4.1 : 6.06,
          'Move Y': hour ? -2.13 : -3.5,
          'Move Z': 0,
          'Turn around': 'z',
          'Turn by': hour ? 55 : -60,
        },
        text: hour
          ? 'Move only the hour hand. Enter X −4.1, Y −2.13 and Z 0 mm. Turn by 55° around Z, then choose Move 1 body.'
          : 'Move only the minute hand. Enter X 6.06, Y −3.5 and Z 0 mm. Turn by −60° around Z, then choose Move 1 body.',
      }
    }
  }
}

export function watchDialogCue(task: WatchStep): Cue | undefined {
  const plan = guide(task)
  if (!plan) return
  const move = plan.tab === 'move'
  if (ed.panel !== (move ? 'transform' : 'pattern')) return
  const dialog = '.dialog.' + ed.panel
  const targets = [dialog + ' [data-watch-tab="' + plan.tab + '"][aria-pressed="false"]']
  if (move) targets.push(dialog + ' .transform-list input:checked:not(:disabled)')
  for (const field of Object.keys(plan.fields)) {
    const attr = move ? 'aria-label' : 'name'
    targets.push(dialog + ' .fields [' + attr + '="' + field + '"]')
  }
  targets.push(dialog + ' button.primary.wide')
  return { targets, text: plan.text }
}

// Numeric inputs in Pattern are native. By value fields also accept the
// editor's unit expressions, including negative distances and angles.
export function watchDialogSatisfied(task: WatchStep, el: HTMLInputElement | HTMLSelectElement) {
  const key = el.name || el.getAttribute('aria-label')
  if (!key) return false
  const target = guide(task)?.fields[key]
  if (typeof target === 'boolean') return el instanceof HTMLInputElement && el.checked === target
  if (typeof target === 'string') return el.value === target
  if (typeof target !== 'number' || el.value.trim() === '') return false
  const n = el.type === 'number' ? Number(el.value) : dimension(el.value, key === 'Turn by' ? '°' : 'mm')
  return Math.abs(n - target) < 0.0005
}

export function WatchDialogNote({ children }: { children?: ReactNode }) {
  const task = ed.watchTask
  const cue = task && watchDialogCue(task)
  if (!cue?.text) return children
  return (
    <div className="watch-dialog-note" role="note" aria-label="Watch instructions">
      {cue.text}
    </div>
  )
}
