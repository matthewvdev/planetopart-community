import { writeAgent } from './agent-build.mjs'
import { libraryId } from './library.mjs'
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
await writeAgent()
// A tutorial movie is optional. Cache it only after the user opens the lesson.
const optional = readdirSync('dist/assets')
  .filter((name) => name.endsWith('.mp4'))
  .map((name) => 'assets/' + name)
const guides = [
  'guides/',
  ...readdirSync('dist/guides', { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => e.name)
    .sort()
    .map((slug) => 'guides/' + slug + '/'),
]
const assets = [
  '.',
  'icon-192.png',
  'icon-512.png',
  'manifest.webmanifest',
  ...guides,
  'guides/PlaneToPart-workshops.zip',
  'connect/planetopart.mjs',
  ...readdirSync('dist/assets')
    .sort()
    .map((name) => 'assets/' + name)
    .filter((name) => !optional.includes(name)),
]
const page = readFileSync('dist/index.html', 'utf8')
const required = assets.filter((name) => name.startsWith('assets/') && page.includes(name))
if (!required.some((name) => name.endsWith('.js'))) throw Error('Missing editor module')
const worker = `
const version = '${libraryId}-editor-${Date.now()}'
const scope = self.registration.scope
const files = ${JSON.stringify(assets)}
const lessons = new Set(${JSON.stringify(optional)}.map(name=>new URL(name,scope).href))
const older = async () => (await caches.keys()).filter(k => k.startsWith('${libraryId}-editor-') && k !== version)
const required = ${JSON.stringify(required)}
async function validate(file,response){
    // A host can briefly return the HTML shell with status 200 for an asset
    // during rollout. Keep the previous working editor in that case too.
      if (!response) throw Error('Missing editor file')
      if (file === '.') {
        const page = await response.text()
        if (!required.every(name=>page.includes(name))) throw Error('Stale editor page')
      } else if (file.endsWith('.zip')) {
        const bytes=new Uint8Array(await response.arrayBuffer())
        if(bytes.length<22 || bytes[0]!==80 || bytes[1]!==75 || bytes[bytes.length-22]!==80 || bytes[bytes.length-21]!==75)throw Error('Incomplete project kit')
      } else if (file.startsWith('guides/')) {
        if (!(await response.text()).includes('?tutorial=' + (file.split('/')[1] || 'builds'))) throw Error('Stale guide')
      } else if ((response.headers.get('content-type') || '').toLowerCase().includes('text/html')) {
        throw Error('Editor asset is still updating')
      }
}
self.addEventListener('message',event=>{
  const mode=event.data?.type
  const reply=event.ports[0]
  if(!reply||!['check-editor','restore-editor'].includes(mode))return
  event.waitUntil((async()=>{
    try {
      const store=await caches.open(version)
      const keys=new Set((await store.keys()).map(req=>req.url))
      const missing=files.filter(file=>!keys.has(new URL(file,scope).href))
      if(missing.length&&mode==='restore-editor'){
        // Only repair names in the current static manifest. Never cache user
        // content or fetch an address supplied by a client.
        for(const file of missing){
          const url=new URL(file,scope)
          const response=await fetch(url,{cache:'reload',credentials:'omit',redirect:'error'})
          if(!response.ok)throw Error('File unavailable')
          await validate(file,response.clone())
          await store.put(url,response)
        }
      }
      reply.postMessage({ready:mode==='restore-editor'||!missing.length})
    } catch {reply.postMessage({ready:false})}
  })())
})
self.addEventListener('install', event=>event.waitUntil((async()=>{
  const store=await caches.open(version)
  try {
    await store.addAll(files.map(file=>new Request(new URL(file,scope), {cache:'reload'})))
    for (const file of files) {
      await validate(file,await store.match(new URL(file,scope),{ignoreVary:true}))
    }
    await self.skipWaiting()
  } catch (error) {
    await caches.delete(version)
    throw error
  }
})()))
// The editor lazily imports STEP, interference, printing and outline tools.
// Keep a compact index of asset URLs for each tab still running an older build.
// Client IDs last for the document's lifetime. A reload retires its old entry
// on the next upgrade. No project data goes into the asset cache.
const assetIndex = new URL('.editor-tab-assets',scope).href
const isAsset = url=>url.startsWith(scope+'assets/')
async function retainLiveTools() {
  const prior=await older()
  const last=prior.pop()
  if (!last) return
  const previous=await caches.open(last)
  const entries=await previous.keys()
  const live=await self.clients.matchAll({type:'window',includeUncontrolled:true})
  const ids=new Set(live.filter(c=>c.url.startsWith(scope)).map(c=>c.id))
  const active=new Map()
  const current=new Set(files.map(name=>new URL(name,scope).href))
  const tools=new Set(entries.map(item=>item.url).filter(isAsset))
  const olderAssets=new Map()
  for(const key of prior) {
    const cache=await caches.open(key)
    const index=await cache.match(assetIndex)
    for(const item of await cache.keys()) {
      if(!isAsset(item.url))continue
      olderAssets.set(item.url,cache)
      // The first releases did not record tab IDs. Their remaining assets
      // may still belong to a running tab when updating an older installation.
      if(!index)tools.add(item.url)
    }
    if(index) {
      for(const [id,urls] of await index.json())
        if(ids.has(id))active.set(id,urls)
    }
  }
  const available=[...tools]
  for(const id of ids) if(!active.has(id)) active.set(id,available)
  const wanted=new Set([...active.values()].flat())
  for(const item of entries) {
    if(!isAsset(item.url) || current.has(item.url))await previous.delete(item)
  }
  for(const [url,cache] of olderAssets) {
    if(current.has(url)||!wanted.has(url)||await previous.match(url))continue
    const asset=await cache.match(url)
    if(asset)await previous.put(url,asset)
  }
  await previous.put(assetIndex,new Response(JSON.stringify([...active])))
  for(const key of prior) await caches.delete(key)
}
self.addEventListener('activate', event=>event.waitUntil((async()=>{
  // If storage runs out, leave existing caches in place. A working update
  // must still be available and older tabs can read the remaining assets.
  try{await retainLiveTools()}catch{}
  await self.clients.claim()
})()))
self.addEventListener('fetch', event=>{
  const req=event.request
  if(req.method!=='GET'||!req.url.startsWith(scope)||req.url.startsWith(scope+'api/')||req.url.startsWith(scope+'mcp'))return
  event.respondWith((async()=>{
    const store=await caches.open(version)
    const match={ignoreSearch:true,ignoreVary:true}
    // The host redirects /index.html to /. Cache a single, non-redirected
    // document per directory, so opening a bookmark and repairing an evicted
    // page work even where the server canonicalizes directory URLs.
    const page=new URL(req.url)
    const key=page.pathname.endsWith('/index.html')?new URL('./',page).href:req
    const current=await store.match(key,match)
    if(current)return current
    if(isAsset(req.url)) {
      for(const previous of (await older()).reverse()) {
        const fallback=await caches.match(req,{...match,cacheName:previous})
        if(fallback)return fallback
      }
    }
    if (lessons.has(req.url) && !req.headers.has('Range')) {
      const response = await fetch(req)
      if (response.status === 200 && response.headers.get('content-type')?.includes('video/mp4')) {
        try { await store.put(req, response.clone()) } catch {}
      }
      return response
    }
    return fetch(req)
  })())
})
`
writeFileSync('dist/sw.js', worker)
