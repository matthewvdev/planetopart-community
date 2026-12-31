import { ed } from './store'

// Frame the dial instead of shrinking it to fit the full length of both straps.
// The normal Fit control still frames the entire model.
export function frameWatch(view: 'dial' | 'movement' | 'straps' = 'dial') {
  const s = ed.stage
  if (!s) return
  s.motion++
  s.az = 0.24
  s.el = 1.22
  if (view === 'straps') return s.fit()
  // Show the 4.16 mm center spacing and the balance bridge before the dial goes on.
  if (view === 'movement') s.target.set(0, -7.25, 5)
  else s.target.set(0, 0, 4)
  s.scale = Math.min(s.width - (ed.compact ? 0 : 90), s.height) / (view === 'movement' ? 18 : 62)
  s.setZoom()
  s.refresh()
}
