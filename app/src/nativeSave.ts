// Capacitor injects these proxies before the JS bundle runs on iOS and Android.
// The same build can therefore run in a browser without native dependencies.
type Write = { path: string; directory: 'CACHE'; data: string; recursive: boolean }
type Bridge = {
  isNativePlatform?: () => boolean
  Plugins?: {
    Filesystem?: {
      writeFile(options: Write): Promise<{ uri: string }>
      appendFile(options: Write): Promise<void>
    }
    Share?: {
      share(options: { files: string[]; title: string; dialogTitle: string }): Promise<unknown>
    }
  }
}

function capacitor() {
  return (globalThis as typeof globalThis & { Capacitor?: Bridge }).Capacitor
}

export function isNative(): boolean {
  return capacitor()?.isNativePlatform?.() === true
}

export async function shareNative(blob: Blob, filename: string): Promise<boolean> {
  if (!isNative()) return false
  const plugins = capacitor()?.Plugins
  const fs = plugins?.Filesystem
  const sheet = plugins?.Share
  if (!fs || !sheet) throw new Error('Export plugins are unavailable in this build.')
  const safe = filename.replace(/[^\p{L}\p{N} ._()-]/gu, '_').replace(/^[. ]+/, '').trim()
  const title = Array.from(safe).slice(-60).join('') || 'Export'
  const path = `planetopart/${Date.now()}/${title}`
  // Bound memory use on small devices. Decode each chunk separately in the native host.
  const chunk = 384 * 1024
  let uri = ''
  for (let i = 0; i < blob.size; i += chunk) {
    const bytes = new Uint8Array(await blob.slice(i, i + chunk).arrayBuffer())
    let binary = ''
    for (let j = 0; j < bytes.length; j += 8192) {
      binary += String.fromCharCode(...bytes.subarray(j, j + 8192))
    }
    const options: Write = { path, directory: 'CACHE', recursive: true, data: btoa(binary) }
    if (i === 0) uri = (await fs.writeFile(options)).uri
    else await fs.appendFile(options)
  }
  if (!uri) throw new Error('The export is empty.')
  // A receiving Android app may still be reading the file after the share sheet closes.
  // Leave the temporary copy in the OS-managed cache.
  await sheet.share({ title, dialogTitle: 'Export model', files: [uri] })
  return true
}
