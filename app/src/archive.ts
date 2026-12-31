import { libraryId } from './libraryId.ts'
import { packedDrawing, unpackDrawing } from './projectIO.ts'
import type { Drawing } from './model'

// Separate stores let the library load just the active copies. Keep one earlier
// nonempty model per project, even if the latest change clears the workspace.
const current = 'projects',
  previous = 'recovery'
let connection: Promise<IDBDatabase> | undefined

function database(): Promise<IDBDatabase> {
  if (connection) return connection
  const pending = new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(libraryId + '.archive', 1)
    let blocked = false
    request.onupgradeneeded = () => {
      for (const name of [current, previous]) {
        if (!request.result.objectStoreNames.contains(name)) {
          request.result.createObjectStore(name, { keyPath: 'id' })
        }
      }
    }
    request.onblocked = () => {
      blocked = true
      reject(new Error('Close other PlaneToPart tabs to update project storage.'))
    }
    request.onerror = () => reject(request.error)
    request.onsuccess = () => {
      const db = request.result
      if (blocked) {
        db.close()
        return
      }
      db.onclose = db.onversionchange = () => {
        db.close()
        if (connection === pending) connection = undefined
      }
      resolve(db)
    }
  })
  connection = pending
  pending.catch(() => {
    if (connection === pending) connection = undefined
  })
  return pending
}

// Resolve on commit. A successful put request can still be rolled back when
// device storage runs out. Let callers handle those errors and blocked access.
async function transaction<T>(
  stores: string[],
  mode: IDBTransactionMode,
  run: (tx: IDBTransaction, rollback: (error: unknown) => void) => IDBRequest<T>,
): Promise<T> {
  const db = await database()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(stores, mode)
    tx.onabort = () => reject(tx.error ?? new Error('Project storage was interrupted.'))
    const rollback = (error: unknown) => {
      reject(error)
      tx.abort()
    }
    try {
      const request = run(tx, rollback)
      tx.oncomplete = () => resolve(request.result)
    } catch (error) {
      rollback(error)
    }
  })
}

// Avoid converting STEP text and mesh buffers into another large JSON string.
// Drawings contain plain objects, arrays and primitive values.
function equal(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false
  if (Array.isArray(a)) {
    if (!Array.isArray(b) || a.length !== b.length) return false
    for (let i = 0; i < a.length; i++) if (!equal(a[i], b[i])) return false
    return true
  }
  const keys = Object.keys(a)
  if (keys.length !== Object.keys(b).length) return false
  return keys.every(
    (k) =>
      Object.prototype.hasOwnProperty.call(b, k) &&
      equal((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]),
  )
}

export async function getArchive(): Promise<Drawing[]> {
  const docs = await transaction<Drawing[]>([current], 'readonly', (tx) => tx.objectStore(current).getAll())
  return docs.map((raw) => unpackDrawing(raw) as Drawing).sort((a, b) => b.modified - a.modified)
}

export async function archive(doc: Drawing): Promise<void> {
  const packed = packedDrawing(doc)
  await transaction([current, previous], 'readwrite', (tx, rollback) => {
    const store = tx.objectStore(current)
    const read = store.get(doc.id)
    read.onsuccess = () => {
      try {
        const old = unpackDrawing(read.result) as Drawing | undefined
        // Reopening, renaming or picking a face must not erase a useful backup.
        if (
          old &&
          (old.features.length || old.paths?.length) &&
          (!equal(old.features, doc.features) ||
            !equal(old.paths ?? [], doc.paths ?? []) ||
            !equal(old.parameters, doc.parameters) ||
            !equal(old.mechanical, doc.mechanical) ||
            !equal(old.planes, doc.planes) ||
            !equal(old.sheets, doc.sheets) ||
            !equal(old.combines ?? [], doc.combines ?? []))
        ) {
          tx.objectStore(previous).put(read.result)
        }
      } catch (error) {
        rollback(error)
      }
    }
    return store.put(packed)
  })
}

export async function forget(id: string): Promise<void> {
  await transaction([current, previous], 'readwrite', (tx) => {
    tx.objectStore(previous).delete(id)
    return tx.objectStore(current).delete(id)
  })
}

export async function recover(id: string): Promise<Drawing | undefined> {
  const raw = await transaction([previous], 'readonly', (tx) => tx.objectStore(previous).get(id))
  return unpackDrawing(raw) as Drawing | undefined
}
