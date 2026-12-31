// Inline MCP Apps view. This is a static template, not a copy of a project.
// The host delivers tool results through the Apps protocol. There is no
// networking, storage, model context update or automatic link opening.
export const cardResource={
  uri:'ui://planetopart/draft-v1.html',name:'PlaneToPart draft',title:'Review the editable parts',
  mimeType:'text/html;profile=mcp-app',
}
export const cardTools=new Set(['create_example','create_model','revise_model'])
export function draftCard(editor) {
  const meta={ui:{csp:{connectDomains:[],resourceDomains:[],frameDomains:[]},prefersBorder:true}}
  const text=String.raw`<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>PlaneToPart · Review the parts</title>
<style>
*{box-sizing:border-box}
:root{--bg:#fff;--ink:#172942;--soft:#4f6078;--muted:#f2f6fc;--line:#d8e3f1;--accent:#1852cb;color-scheme:light}
:root[data-theme=dark]{--bg:#172130;--ink:#edf3ff;--soft:#becce4;--muted:#223248;--line:#3e516c;--accent:#9abfff;color-scheme:dark}
body{margin:0;background:var(--bg);color:var(--ink);font:14px/1.45 system-ui,sans-serif;overflow-wrap:anywhere}
main{padding:16px;max-width:760px;margin:auto}
header,footer,.chips,summary{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
header{justify-content:space-between;color:var(--soft);font-size:12px}
header b{font-weight:720;font-size:17px;letter-spacing:-.6px;color:var(--ink)}
header b span,header em{color:var(--accent);font-style:normal}
h1{font-size:21px;line-height:1.2;margin:12px 0 4px;letter-spacing:-.6px}
p{margin:6px 0;color:var(--soft)}
.chips{margin:12px 0;gap:6px}
.chips span,.chips b{padding:4px 8px;border-radius:6px;font-size:13px;background:var(--muted);font-variant-numeric:tabular-nums}
.chips b{font-weight:600;color:var(--accent)}
#parts{max-height:310px;overflow:auto;border-block:1px solid var(--line);overscroll-behavior:contain}
details+details{border-top:1px solid var(--line)}
summary{padding:8px 0;list-style:none;cursor:pointer;font-weight:600;min-height:41px}
summary:after{content:'+';color:var(--accent);text-align:center;width:16px;font-size:16px}
details[open]>summary:after{content:'−'}
summary::-webkit-details-marker{display:none}
summary i{width:12px;height:12px;border:1px solid #80808055;border-radius:4px}
summary span{flex:1}summary small{font-weight:400;color:var(--soft)}
details div{padding:0 14px 8px 20px}
details p{margin:0 0 4px;font-size:13px}
footer{margin-top:14px}
button{font:inherit;cursor:pointer;font-weight:600;min-height:42px;padding:8px 13px;border-radius:9px;border:1px solid var(--line);background:var(--bg);color:var(--ink)}
#open{background:#1954d2;color:white;border-color:transparent}
button:hover{filter:brightness(1.1)}button:focus-visible,summary:focus-visible,textarea:focus{outline:2px solid var(--accent);outline-offset:-2px}
small{color:var(--soft);font-size:12px}
#note{margin-top:10px;font-size:12px}
textarea{width:100%;margin:10px auto 0;background:var(--muted);border:1px solid var(--line);padding:6px;border-radius:8px;color:var(--ink);font-size:13px;resize:vertical}
@media(max-width:365px){main{padding:12px}button{font-size:13px;padding-inline:10px}summary small{font-size:11px}h1{font-size:19px}}
</style></head>
<body><main data-editor="${encodeURIComponent(editor)}">
<header><b>PlaneTo<span>Part</span></b><em>Editable draft</em></header>
<h1 id="title">Preparing your draft…</h1>
<p id="summary" role="status">Your saved projects stay untouched.</p>
<section id="draft" hidden>
<p id="revision" hidden></p>
<div class="chips" id="vars"></div>
<section id="parts" aria-label="Bodies and features"></section>
<footer>
<button id="open" type="button">Review in 3D ↗</button>
<button id="show" type="button" aria-expanded="false" aria-controls="url">Show link</button>
</footer>
<textarea readonly rows="3" aria-label="Full review link" id="url" hidden></textarea>
<p id="note">Check the fit in the editor, then open an editable copy. Anyone with the link can see this design.</p>
</section>
</main>
<script>
'use strict'
const byId=id=>document.getElementById(id)
const editor=decodeURIComponent(document.querySelector('main').dataset.editor)
const send=data=>window.parent.postMessage({jsonrpc:'2.0',...data},origin||'*')
const inform=(method,params={})=>send({method,params})
const node=(tag,text,parent)=>{
 const el=document.createElement(tag)
 el.textContent=text
 parent.appendChild(el)
 return el
}
let origin='',ready=false,serial=1,pending,watch,timeout,canOpen=true
const theme=ctx=>{
 if(ctx?.theme==='light'||ctx?.theme==='dark')document.documentElement.dataset.theme=ctx.theme
}
function show(on) {
 byId('url').hidden=!on
 byId('show').setAttribute('aria-expanded',String(on))
 byId('show').textContent=on?'Hide link':'Show link'
 if(on) {byId('url').focus();byId('url').select()}
}
function fallback() {
 clearTimeout(timeout)
 pending=undefined
 show(true)
 byId('note').textContent='Copy this link into your browser or choose Paste a draft in PlaneToPart. Anyone with the link can see the design.'
}
byId('show').onclick=()=>show(byId('url').hidden)
byId('open').onclick=()=>{
 if(!ready||!byId('url').value)return
 if(!canOpen)return fallback()
 pending=++serial
 clearTimeout(timeout)
 timeout=setTimeout(fallback,4500)
 send({id:pending,method:'ui/open-link',params:{url:byId('url').value}})
}
function problem(text) {
 byId('title').textContent='Check the draft'
 byId('summary').textContent=text
 byId('draft').hidden=true
 byId('url').value=''
}
function render(result) {
 const data=result?.structuredContent
 if(result?.isError||!data)return problem(result?.content?.[0]?.text||'Review the tool reply in the conversation.')
 if(typeof data.reviewUrl!=='string'||data.reviewUrl.length>50200||!data.reviewUrl.startsWith(editor+'#draft=')||
   !/^1(?:[jz]\.[A-Za-z0-9_-]+|e\.[a-z0-9_-]+\.[A-Za-z0-9_-]+)$/.test(data.reviewUrl.slice(editor.length+7))||
   !Array.isArray(data.parts)||!Array.isArray(data.variables))return problem('Ask for a new PlaneToPart link.')
 byId('url').value=data.reviewUrl
 show(false)
 byId('draft').hidden=false
 byId('title').textContent=data.name
 byId('summary').textContent=data.bodies+(data.bodies===1?' body':' bodies')+' · '+data.features+(data.features===1?' feature':' features')+' · '+data.linkedDimensions+(data.linkedDimensions===1?' linked dimension':' linked dimensions')
 const delta=byId('revision')
 const change=data.revision
 const affected=Array.isArray(change?.affectedBodyIds)?change.affectedBodyIds.slice(0,64):[]
 delta.hidden=!change
 if(change) {
  const edits=Array.isArray(change.variables)?change.variables.slice(0,3).map(v=>v.name+' '+(v.from??'—')+' → '+(v.to??'—')):[]
  delta.textContent=['Revised copy', ...edits, affected.length+' '+(affected.length===1?'body':'bodies')+' affected'].join(' · ')
 }
 const vars=byId('vars')
 vars.replaceChildren()
 for(const item of data.variables.slice(0,8))node('span',item.name+' = '+item.formula,vars)
 if(data.variables.length>8)node('b','+'+(data.variables.length-8)+' more',vars)
 const list=byId('parts')
 list.replaceChildren()
 for(const part of data.parts.slice(0,32)){
   const row=node('details','',list)
   const title=node('summary','',row)
   const color=node('i','',title)
   if(/^#[a-f0-9]{6}$/i.test(part.color))color.style.backgroundColor=part.color
   node('span',part.name,title)
   node('small',affected.includes(part.id)?'Changed':part.type,title)
   const detail=node('div','',row)
   node('p',part.dimensions,detail)
   if(Array.isArray(part.sculptLayers))node('p','Sculpt layers · '+part.sculptLayers.slice(0,7).join(' / '),detail)
   for(const item of (part.operations||[]).slice(0,64))node('p',item.name+' · '+item.op+' · '+item.dimensions,detail)
 }
}
function receive(event) {
 const m=event.data
 if(event.source!==window.parent||!m||m.jsonrpc!=='2.0'||(origin&&event.origin!==origin))return
 if(!ready){
   if(m.id!==1||m.method)return
   if(!m.result?.protocolVersion)return problem('Use the review link in your conversation.')
   origin=event.origin==='null'?'':event.origin
   ready=true
   theme(m.result.hostContext)
   canOpen=!!m.result.hostCapabilities?.openLinks
   inform('ui/notifications/initialized')
   watch=new ResizeObserver(()=>inform('ui/notifications/size-changed',{height:Math.ceil(document.querySelector('main').getBoundingClientRect().height)}))
   watch.observe(document.querySelector('main'))
   return
 }
 if(m.method==='ui/notifications/tool-result')render(m.params)
 else if(m.method==='ui/notifications/tool-cancelled')problem('The agent cancelled the draft.')
 else if(m.method==='ui/notifications/host-context-changed')theme(m.params)
 else if(m.method==='ui/resource-teardown'){
   watch?.disconnect();clearTimeout(timeout)
   window.removeEventListener('message',receive)
   send({id:m.id,result:{}})
 }else if(m.method==='ping')send({id:m.id,result:{}})
 else if(pending!==undefined&&m.id===pending&&!m.method){
   clearTimeout(timeout)
   pending=undefined
   if(m.error||m.result?.isError)fallback()
 }
}
if(window.parent!==window){
 window.addEventListener('message',receive)
 send({id:1,method:'ui/initialize',params:{protocolVersion:'2026-01-26',appInfo:{name:'planetopart-draft',version:'1.0.0'},appCapabilities:{availableDisplayModes:['inline']}}})
}else problem('Open this card inside your agent or use the review link.')
</script></body></html>`
  return {uri:cardResource.uri, mimeType:cardResource.mimeType, text, _meta:meta}
}
