// Losing capture can precede a real release over the moving handle. Observe
// the matching release on the window for the lifetime of this one pull.
// An explicit cancellation or a missing release must never save an edit.
export function watchPull(
  canvas: HTMLCanvasElement,
  start: PointerEvent,
  move: (event: PointerEvent) => void,
  up: (event: PointerEvent) => void,
  interrupt: (reason: string) => void,
) {
  const controller = new AbortController()
  const { signal } = controller
  const capture = { capture: true, signal }
  const matches = (e: PointerEvent) => e.pointerId === start.pointerId
  const lost = () => interrupt('The browser missed the release.')
  let timer: number | undefined
  let detached = false
  signal.addEventListener('abort', () => window.clearTimeout(timer))

  function release(e: PointerEvent) {
    if (matches(e)) up(e)
  }
  function cancel(e: PointerEvent) {
    if (!matches(e)) return
    if (start.pointerType === 'touch') interrupt('Touch input was interrupted.')
    else if (start.pointerType === 'pen') interrupt('Pen input was interrupted.')
    else interrupt('The browser interrupted the drag.')
  }
  function hidden() {
    if (document.hidden) interrupt('The editor went into the background.')
  }
  function detach(e: PointerEvent) {
    if (!matches(e) || detached) return
    detached = true
    // A release can arrive on a different element in the same event turn.
    if (!e.buttons) timer = window.setTimeout(lost, 160)
    window.addEventListener('pointermove', continueDrag, capture)
    window.addEventListener('pointerdown', nextPress, capture)
  }
  function nextPress(e: PointerEvent) {
    if (matches(e)) lost()
  }
  function continueDrag(e: PointerEvent) {
    if (!matches(e)) return
    if (!e.buttons && e.pointerType === 'mouse') return lost()
    window.clearTimeout(timer)
    // Native handlers still receive events over the canvas and grips.
    if (
      e.target === canvas ||
      (e.target instanceof Element && e.target.closest('#gizmo .arrow, #handles, #edge-grip, #surface-grip'))
    )
      return
    move(e)
  }
  window.addEventListener('pointerup', release, capture)
  window.addEventListener('pointercancel', cancel, capture)
  window.addEventListener('blur', () => interrupt('The window lost focus.'), { signal })
  document.addEventListener('visibilitychange', hidden, { signal })
  canvas.addEventListener('lostpointercapture', detach, { signal })
  return () => controller.abort()
}
