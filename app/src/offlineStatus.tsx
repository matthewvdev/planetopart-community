import { useEffect, useState } from 'react'
import { HardDrive, HardDriveDownload, LoaderCircle } from 'lucide-react'
import './offlineStatus.css'

type Readiness = 'checking' | 'ready' | 'missing' | 'unavailable' | 'local' | 'development'
const local =
  location.protocol === 'file:' || location.hostname === 'editor.planetopart.invalid' || 'Capacitor' in window
const initial: Readiness = local
  ? 'local'
  : import.meta.env.DEV
    ? 'development'
    : 'serviceWorker' in navigator
      ? 'checking'
      : 'unavailable'

// Ask the controlling worker to verify its own manifest. Being online or having
// a registered worker by itself says nothing about an evicted CAD engine.
export function OfflineStatus({ detail = false }: { detail?: boolean }) {
  const [state, set] = useState<Readiness>(initial)
  const [request, repair] = useState(0)
  const [online, availability] = useState(navigator.onLine)
  useEffect(() => {
    if (initial !== 'checking') return
    const worker = navigator.serviceWorker
    let cancelled = false,
      port: MessagePort | undefined
    let timer: number | undefined
    const dispose = () => {
      window.clearTimeout(timer)
      port?.close()
    }
    const finish = (value: Readiness) => {
      dispose()
      if (!cancelled) set(value)
    }
    const check = (restore = false) => {
      dispose()
      const active = worker.controller
      timer = window.setTimeout(() => finish('unavailable'), restore ? 65000 : active ? 8000 : 45000)
      if (!active) return
      const channel = new MessageChannel()
      port = channel.port1
      port.onmessage = (e) => finish(e.data?.ready ? 'ready' : 'missing')
      try {
        active.postMessage({ type: restore ? 'restore-editor' : 'check-editor' }, [channel.port2])
      } catch {
        finish('unavailable')
      }
    }
    const refresh = () => {
      if (!document.hidden) check()
    }
    const network = () => {
      availability(navigator.onLine)
      refresh()
    }
    worker.addEventListener('controllerchange', refresh)
    document.addEventListener('visibilitychange', refresh)
    window.addEventListener('online', network)
    window.addEventListener('offline', network)
    check(request > 0)
    return () => {
      cancelled = true
      dispose()
      worker.removeEventListener('controllerchange', refresh)
      document.removeEventListener('visibilitychange', refresh)
      window.removeEventListener('online', network)
      window.removeEventListener('offline', network)
    }
  }, [request])
  if (state === 'development')
    return detail ? (
      <p className="agent-offline">
        Keep this development server running. The production web editor can save its tools for offline use.
      </p>
    ) : null
  const ready = state === 'ready' || state === 'local'
  const caption =
    state === 'checking'
      ? 'Preparing offline tools…'
      : ready
        ? 'Offline ready'
        : state === 'missing'
          ? 'Offline files missing'
          : 'Offline access unconfirmed'
  const note =
    state === 'local'
      ? 'This editor runs locally. Save a .planetopart file to keep the editable design.'
      : state === 'checking'
        ? 'Keep the editor open while the tools and lessons are saved in this browser.'
        : ready
          ? 'The editor and lessons are saved in this browser. Export a .planetopart file to keep a separate copy. Clearing site data removes offline access.'
          : state === 'missing'
            ? 'Reconnect and restore the missing files before working offline. Save an editable project file first.'
            : 'Save a .planetopart file. To prepare offline access, reopen the editor online in a browser that allows site storage.'
  const Icon = state === 'checking' ? LoaderCircle : ready ? HardDrive : HardDriveDownload
  return (
    <div className={'offline-state' + (detail ? ' detailed' : '')} data-state={state}>
      <span title={note} role="status">
        <Icon size={15} />
        {caption}
      </span>
      {detail && <p>{note}</p>}
      {state === 'missing' && online && (
        <button
          type="button"
          onClick={() => {
            set('checking')
            repair(request + 1)
          }}
        >
          Restore files
        </button>
      )}
    </div>
  )
}
