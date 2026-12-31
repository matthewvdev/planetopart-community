import { ed } from './store.ts'
import { exportProject } from './files.ts'
import { maxProjectBytes } from './projectIO.ts'
import { importFile } from './FilePanel'
import { canSearch } from './CommandPanel.tsx'
import './desktop.css'

type Incoming = (files: File[], insert?: boolean) => Promise<void>
type Save = (blob: Blob, name: string) => Promise<void>
type Message = { postMessage(value: string): void }
type Mac = {
  webkit?: { messageHandlers?: { planeToPartReady?: Message } }
  planeToPartDesktop?: {
    command: (id: string) => Promise<boolean>
    receive: (files: { name: string; data: string }[], insert: boolean) => Promise<boolean>
  }
}
const available = (allowHome = false) =>
  ed.ready &&
  !ed.start &&
  (!ed.panel || (allowHome && ed.panel === 'home')) &&
  canSearch() &&
  !ed.direct?.pending &&
  !ed.direct?.dragging &&
  !ed.surface
const blocked = 'Finish or cancel the current edit before opening another file.'
export function bindDesktop(incoming: Incoming, save: Save) {
  window.addEventListener(
    'keydown',
    (e) => {
      if (
        ed.panel !== 'home' ||
        e.defaultPrevented ||
        e.isComposing ||
        !(e.ctrlKey || e.metaKey) ||
        e.altKey ||
        e.shiftKey ||
        e.key.toLowerCase() !== 'o'
      )
        return
      e.preventDefault()
      if (!e.repeat && available(true)) importFile()
    },
    true,
  )
  const show = (value: string) => {
    document.body.dataset.drop = value
  }
  const clear = () => {
    delete document.body.dataset.drop
  }
  const files = (e: DragEvent) => e.dataTransfer?.types.includes('Files')
  const prompt = (e: DragEvent) => {
    if (!files(e)) return
    e.preventDefault()
    const ok = available(true)
    e.dataTransfer!.dropEffect = ok ? 'copy' : 'none'
    show(
      !ok
        ? blocked
        : ed.panel === 'home'
          ? 'Drop to open as a new design'
          : e.altKey
            ? 'Drop to insert into this design'
            : 'Drop to open · Hold Option or Alt to insert',
    )
  }
  window.addEventListener('dragenter', prompt)
  window.addEventListener('dragover', prompt)
  window.addEventListener('dragleave', (e) => {
    if (
      !e.relatedTarget ||
      e.clientX <= 0 ||
      e.clientY <= 0 ||
      e.clientX >= innerWidth ||
      e.clientY >= innerHeight
    )
      clear()
  })
  window.addEventListener('dragend', clear)
  window.addEventListener('blur', clear)
  window.addEventListener('drop', (e) => {
    clear()
    if (!files(e)) return
    e.preventDefault()
    if (!available(true)) return ed.toast(blocked)
    const set = Array.from(e.dataTransfer!.files)
    if (set.length) void incoming(set, ed.panel !== 'home' && e.altKey)
  })
  // Windows sends fixed menu identifiers to the bundled page. Messages
  // never travel back to the host, and the page receives no native APIs.
  if (location.href === 'https://editor.planetopart.invalid/index.html') {
    window.addEventListener('planetopart-menu', (event) => {
      if (event instanceof CustomEvent && menuCommand(event.detail)) event.preventDefault()
    })
    return
  }
  // The Mac host only passes files already chosen by the user. There is no
  // filesystem API in the editor and no host object in ordinary browsers.
  const host = window as Window & Mac
  const ready = host.webkit?.messageHandlers?.planeToPartReady
  if (!ready || location.protocol !== 'file:') return
  host.planeToPartDesktop = {
    async command(id) {
      if (id !== 'save') return menuCommand(id)
      if (!available()) return false
      const name =
        ed.doc.name
          .replace(/[^\p{L}\p{N}_. -]/gu, '_')
          .replace(/^[. ]+/, '')
          .trim() || 'Design'
      await save(exportProject(ed.doc), name + '.planetopart')
      return true
    },
    async receive(batch, insert) {
      if (!available(!insert) || !batch.length || batch.length > 500) return false
      if (
        batch.reduce((sum, f) => sum + f.data.length, 0) >
        4 * Math.ceil(maxProjectBytes / 3) + batch.length * 4
      )
        throw Error('Choose files totalling at most 80 MB.')
      const files = batch.map(({ name, data }) => {
        const raw = atob(data),
          bytes = new Uint8Array(raw.length)
        for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i)
        return new File([bytes], name)
      })
      await incoming(files, insert)
      return true
    },
  }
  ready.postMessage('ready')
}

function menuCommand(id: string) {
  const fromHome = ['start', 'new', 'library', 'examples', 'help', 'builds', 'practice'].includes(id)
  if (!available(fromHome)) return false
  switch (id) {
    case 'start':
      ed.show('home')
      break
    case 'new':
      ed.create()
      break
    case 'library':
      ed.show('library')
      break
    case 'examples':
      ed.show('examples')
      break
    case 'builds':
    case 'practice':
      ed.learnTab = id
      ed.show('learn')
      break
    case 'export':
      ed.show('export')
      break
    case 'search':
      ed.show('commands')
      break
    case 'fit':
      ed.stage?.fit()
      break
    case 'home':
      ed.stage?.orient('home')
      break
    case 'help':
      ed.show('help')
      break
    default:
      return false
  }
  return true
}
