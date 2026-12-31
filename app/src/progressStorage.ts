import { libraryId } from './libraryId.ts'

// Small markers only. Full project data belongs to the IndexedDB archive.
// If the browser refuses a write, prefer this tab's newer checkpoint over
// stale persistent data. Keep memory as a last resort in private web views.
const prefix = libraryId + '.tab-marker.v1:'
const transient = new Map<string, string | null>()

export function readMarker(key: string): string | null {
  if (transient.has(key)) return transient.get(key) ?? null
  try {
    const value = sessionStorage.getItem(prefix + key)
    if (value !== null) {
      transient.set(key, value || null)
      return value || null
    }
  } catch {}
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

export function writeMarker(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key)
    else localStorage.setItem(key, value)
  } catch {
    transient.set(key, value)
    try {
      sessionStorage.setItem(prefix + key, value ?? '')
    } catch {}
    return false
  }
  transient.delete(key)
  try {
    sessionStorage.removeItem(prefix + key)
  } catch {}
  return true
}

export function temporaryProgress() {
  if (transient.size) return true
  try {
    for (let i = 0; i < sessionStorage.length; i++) {
      if (sessionStorage.key(i)?.startsWith(prefix)) return true
    }
  } catch {}
  return false
}
