import { ed } from '../store'
import { takeDraft } from './transfer'

export const webEditor =
  (location.protocol === 'https:' || location.protocol === 'http:') &&
  location.hostname !== 'editor.planetopart.invalid' &&
  !('Capacitor' in window)
export function editorBase() {
  // Offline drafts remain local fragments. Only web editors offer links and a same-origin MCP endpoint.
  return webEditor ? location.origin + '/' : ''
}

// Keep incoming data transient, out of the editor history and saved library.
// A draft has priority over launch parameters such as ?new and ?example.
export function takeAgentLaunch() {
  const hash = takeDraft()
  const url = new URL(location.href)
  const connect = url.searchParams.get('connect') === '1'
  const workshop = url.searchParams.get('workshop')
  const starter = workshop ? 'workshop:' + workshop : url.searchParams.get('starter')
  if (!hash && !connect && !starter) return false
  for (const key of ['connect', 'starter', 'workshop', 'sculpt', 'new', 'example', 'tutorial', 'demo'])
    url.searchParams.delete(key)
  try {
    history.replaceState(history.state, '', url.pathname + url.search)
  } catch {}
  ed.draftText = hash
  ed.draftStarter = hash ? undefined : starter || undefined
  return true
}
export function listenForDrafts() {
  const accept = () => {
    if (!location.hash.startsWith('#draft=')) return
    const text = takeDraft()
    if (!text) return
    ed.draftText = text
    ed.draftStarter = undefined
    if (ed.builderIssue || (ed.panel && ed.panel !== 'agent' && ed.panel !== 'home')) {
      ed.toast('Draft received. Finish this edit, then open Connect agent to review it.')
      return
    }
    ed.show('agent')
  }
  window.addEventListener('hashchange', accept)
  return () => window.removeEventListener('hashchange', accept)
}
