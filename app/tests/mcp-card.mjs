// Chrome with an isolated local host and an iframe on a distinct origin.
// Pass a compiled MCP Apps AppBridge harness as argv[3] for SDK interop.
import { chromium } from 'playwright-core'
import { readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
const base=process.argv[2]||'http://127.0.0.1:5281/'
const directory=process.env.PTP_GUIDE_DIR
const script=process.argv[3]?await readFile(process.argv[3],'utf8'):`
const frame=document.querySelector('iframe')
function post(data){frame.contentWindow.postMessage({jsonrpc:'2.0',...data},new URL(window.resource).origin)}
let teardown
window.stopView=()=>new Promise(resolve=>{teardown=resolve;post({method:'ui/resource-teardown',id:24,params:{}})})
window.addEventListener('message',e=>{
 if(e.source!==frame.contentWindow||e.origin!==new URL(window.resource).origin)return
 const {method,params,id,result}=e.data
 if(method==='ui/initialize')post({id,result:{hostInfo:{name:'Test',version:'1'},hostContext:{theme:window.theme},hostCapabilities:{openLinks:{}},protocolVersion:'2026-01-26'}})
 if(method==='ui/notifications/initialized'){
  post({method:'ui/notifications/tool-input',params:{arguments:window.args}})
  post({method:'ui/notifications/tool-result',params:window.reply})
 }
 if(method==='ui/notifications/size-changed')frame.height=String(params.height)
 if(method==='ui/open-link'){window.opened.push(params.url);post({id,result:{isError:!window.allow}})}
 if(id===24&&result)teardown(result)
})
frame.src=window.resource
`
const rpc=async(method,params={})=>{
 const r=await fetch(new URL('mcp',base),{method:'POST',headers:{'Content-Type':'application/json',Accept:'application/json, text/event-stream'},body:JSON.stringify({id:1,jsonrpc:'2.0',method,params})})
 const {result,error}=await r.json()
 assert.equal(error,undefined)
 return result
}
const {tools}=await rpc('tools/list')
const uri=tools.find(t=>t.name==='create_example')._meta.ui.resourceUri
const {contents:[card]}=await rpc('resources/read',{uri})
const browser=await chromium.launch({channel:'chrome'})
try{
 const origin='https://host.example.invalid/'
 const resource='https://card.example.invalid/draft'
 for(const [width,theme,bad] of [[540,'light',false],[320,'dark',false],[340,'light',true]]) {
   const args={example:'dial',variables:[{name:'Shaft',formula:'36 mm'}]}
   const original=await rpc('tools/call',{name:'create_example',arguments:{example:'dial'}})
   const reply=width===320?await rpc('tools/call',{name:'revise_model',arguments:{draft:original.structuredContent.reviewUrl,variables:args.variables}})
      :await rpc('tools/call',{name:'create_example',arguments:args})
   const data=reply.structuredContent
   const fullUrl=data.reviewUrl
   assert.equal(data.variables[3].value,36.5)
   if(bad) data.reviewUrl='https://wrong.example.invalid/#draft=1e.dial.W10'
   const page=await browser.newPage({viewport:{width,height:680}})
   const problems=[],extra=[]
   page.setDefaultTimeout(8000)
   page.on('pageerror',e=>problems.push(e.message))
   page.on('console',m=>{if(m.type()==='error')problems.push(m.text().slice(0,130))})
   await page.route('**/*',async route=>{
     const url=route.request().url()
     if(url===resource)return route.fulfill({body:card.text,contentType:'text/html; charset=utf-8'})
     if(url===origin+'host.js')return route.fulfill({body:script,contentType:'text/javascript'})
     if(url===origin)return route.fulfill({contentType:'text/html',body:'<!doctype html><style>body{margin:0}iframe{width:100%;border:0;display:block}</style><iframe sandbox="allow-scripts allow-same-origin"></iframe><script type="module" src="/host.js"></script>'})
     extra.push(url)
     return route.abort()
   })
   await page.addInitScript(data=>{if(top===window)Object.assign(window,data)}, {args,reply,resource,allow:false,opened:[],problems:[],theme})
   try{
    await page.goto(origin)
    const view=page.frameLocator('iframe')
    if(bad){
      await view.getByText('Check the draft').waitFor()
      assert.equal(await view.locator('#open').isVisible(),false)
    }else{
      await view.getByText('Indexing dial').waitFor()
      assert.equal(await view.locator('details').count(),4)
      if(width===320) {
       assert.match(await view.locator('#revision').innerText(),/Shaft 30 → 36.*Bore 30.5 → 36.5.*3 bodies affected/)
       assert.equal(await view.getByText('Changed',{exact:true}).count(),3)
      }else assert.ok(await view.locator('#revision').isHidden())
      assert.equal(await view.locator('html').getAttribute('data-theme'),theme)
      assert.equal(await view.locator('main').evaluate(el=>el.scrollWidth<=el.clientWidth),true)
      await view.getByText('Mounting plate').click()
      assert.match(await view.locator('details[open]').innerText(),/36.5 mm through/)
      await page.waitForTimeout(160)
      if(directory)await page.locator('iframe').screenshot({path:directory+'/mcp-card-'+width+'.png'})
      assert.deepEqual(await page.evaluate(()=>window.opened),[])
      await view.locator('#open').click()
      await view.locator('textarea').waitFor()
      assert.equal(await view.locator('textarea').inputValue(),fullUrl)
      await view.locator('#show').click()
      await page.evaluate(()=>window.allow=true)
      await view.locator('#open').click()
      await page.waitForFunction(()=>window.opened.length===2)
      assert.deepEqual(await page.evaluate(()=>window.opened),[fullUrl,fullUrl])
      assert.equal(await view.locator('textarea').isVisible(),false)
    }
    await page.evaluate(()=>Promise.race([window.stopView(),new Promise((_,reject)=>setTimeout(()=>reject(Error('Teardown timed out')),4000))]))
    assert.deepEqual(extra,[])
    assert.deepEqual(await page.evaluate(()=>window.problems),[])
    assert.deepEqual(problems,[])
    console.log(width,theme,bad?'foreign link rejected':'Open, manual fallback, disclosure and teardown passed',process.argv[3]?'SDK':'local')
   }catch(e){console.error(problems,await page.evaluate(()=>window.problems)); throw e}
   finally{await page.close()}
 }
}finally{await browser.close()}
