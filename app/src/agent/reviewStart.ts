// Some browsers can crash when a worker is terminated while compiling a
// WebAssembly module. Start it without project data. Navigation can cancel
// its place in the queue immediately, even while the module is loading.
// A ready worker is handed to exactly one review, then retired by the caller.
type Request = {
  resolve: (worker: Worker) => void
  reject: (err: Error) => void
  detach: () => void
}

export function reviewStarter(create: () => Worker, assets: () => { solid: string; cad: string }) {
  const queue = new Set<Request>()
  let warming = false
  function pump() {
    if (warming || !queue.size) return
    warming = true
    let worker: Worker | undefined
    let done = false
    const timer = window.setTimeout(() => finish(false), 45000)
    const finish = (ok: boolean) => {
      if (done) return
      done = true
      window.clearTimeout(timer)
      warming = false
      if (worker) worker.onmessage = worker.onerror = worker.onmessageerror = null
      const next = queue.values().next().value
      if (ok && worker && next) {
        queue.delete(next)
        next.detach()
        next.resolve(worker)
        pump()
      } else {
        worker?.terminate()
        for (const request of queue) {
          request.detach()
          request.reject(Error('Could not load the model preview. Reopen the editor and try again.'))
        }
        queue.clear()
      }
    }
    try {
      worker = create()
      worker.onerror = (event) => {
        event.preventDefault()
        finish(false)
      }
      worker.onmessageerror = () => finish(false)
      worker.onmessage = (event) => finish(event.data?.ready === true)
      worker.postMessage({ init: true, ...assets() })
    } catch {
      finish(false)
    }
  }
  return (signal: AbortSignal) =>
    new Promise<Worker>((resolve, reject) => {
      signal.throwIfAborted()
      const abort = () => {
        queue.delete(request)
        reject(signal.reason)
      }
      const request = { resolve, reject, detach: () => signal.removeEventListener('abort', abort) }
      queue.add(request)
      signal.addEventListener('abort', abort, { once: true })
      pump()
    })
}
