import { libraryId } from './libraryId.ts'
/**
 * Font files that the person opened, kept in this browser or app and nowhere else. A design only holds the outlines of the
 * letters it uses, never a font.
 *
 * Where nothing can be stored, as in a private window, they last until the page is closed.
 */
export interface KeptFont {
  key: string
  name: string
  bytes: Uint8Array
}
const NAME = libraryId + '.fonts',
  STORE = 'fonts'
/** What is known without the database. */
const here = new Map<string, KeptFont>()
let known: Promise<void> | undefined

function database(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(NAME, 1)
    request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: 'key' })
    request.onsuccess = () => resolve(request.result)
    request.onerror = request.onblocked = () => reject(request.error ?? Error('Fonts cannot be stored here.'))
  })
}
/** One request to the store. undefined where there is none. */
async function ask<T>(
  mode: IDBTransactionMode,
  run: (s: IDBObjectStore) => IDBRequest<T>,
): Promise<T | undefined> {
  if (typeof indexedDB === 'undefined') return
  try {
    const db = await database()
    try {
      return await new Promise<T>((resolve, reject) => {
        const tx = db.transaction(STORE, mode),
          request = run(tx.objectStore(STORE))
        tx.oncomplete = () => resolve(request.result)
        tx.onabort = tx.onerror = () => reject(tx.error)
      })
    } finally {
      db.close()
    }
  } catch {
    return
  }
}
/** All fonts of the person's own on this device, by name. */
export async function fontsKept(): Promise<KeptFont[]> {
  await (known ??= ask<KeptFont[]>('readonly', (s) => s.getAll()).then((list) => {
    for (const f of list ?? []) if (!here.has(f.key)) here.set(f.key, f)
  }))
  return [...here.values()].sort((a, b) => a.name.localeCompare(b.name))
}
export async function keepFont(font: KeptFont): Promise<void> {
  await fontsKept()
  here.set(font.key, font)
  await ask('readwrite', (s) => s.put(font))
}
export async function forgetFont(key: string): Promise<void> {
  await fontsKept()
  here.delete(key)
  await ask('readwrite', (s) => s.delete(key))
}
