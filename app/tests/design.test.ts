import test from 'node:test'
import assert from 'node:assert/strict'
import {dimension} from '../src/dimension.ts'
import {sample,modify,readDrawing,expand} from '../src/model.ts'
test('dimension input expands units, fractions and expressions',()=>{
 for(const [raw,n] of Object.entries({'25+2*5':35,'1 1/2 in':38.1,'2 cm + 1 in':45.4,'3/8"':9.525,'(13.5+6.5)/2':10,'-5 + 2':-3,'25,5':25.5,'1ft':304.8})){
   assert.ok(Math.abs(dimension(raw)-n)<1e-7,raw)
 }
 for(const raw of ['','3/0','a.b','(2','1,2,3','3(4)','abs(3)','3deg'])assert.ok(Number.isNaN(dimension(raw)),raw)
 assert.equal(dimension('pi rad','°'),180)
})
test('project roundtrip preserves supports and moves all patterned holes',()=>{
 const doc=sample(), fs=readDrawing(JSON.parse(JSON.stringify(doc))).features
 const moved=modify(fs,'plate',{x:35,h:20})
 const boss=moved.find(f=>f.id==='boss')!
 assert.equal(boss.x,35);assert.equal(boss.z,20)
 assert.equal(expand(moved).filter(m=>m.id.startsWith('holes~')).length,4)
 assert.equal(doc.features[0].x,0)
})
test('shell geometry follows height, wall and cap changes',async()=>{
  const {buildSolids,initKernel}=await import('../src/kernel.ts')
  await initKernel()
  const f={...sample().features[0],w:40,d:30,h:12,size:0,radius:0,shell:{wall:2,open:'top' as const}}
  const result=buildSolids(expand([f]))
  assert.equal(Math.round(result[0].volume),40*30*12-36*26*10)
  const tube=buildSolids(expand(modify([f],f.id,{h:33,shell:{wall:3,open:'both'}})))
  assert.equal(Math.round(tube[0].volume),(40*30-34*24)*33)
})
