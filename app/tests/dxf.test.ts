import { readFileSync, writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { exportDXF, importDXF } from '../src/dxf.ts'
import { base, sample, expand, type Feature } from '../src/model.ts'
async function test() {
  const fs = expand(sample().features)
  const blob = exportDXF(fs)
  const dxf = await blob.text()
  const out = importDXF(dxf)
  assert.equal(out.length, 11)
  const near = (a:number,b:number) => assert.ok(Math.abs(a-b)<1e-5, a+' != '+b)
  out.forEach((f,i)=>{
    assert.equal(f.shape,fs[i].shape)
    assert.equal(f.h,0)
    assert.equal(f.id, f.body)
    assert.equal(f.name, fs[i].name)
    for (const key of ['w','d','radius','x','y'] as const) near(f[key],fs[i][key])
  })
  for (const rotation of [-20,0,1,35,60,169]) {
    for (const [w,d,radius] of [[40,50,0],[40,50,1],[40,50,20],[40,20,10],[40,41,19.99],[40,40,20]]) {
      const f = {...base,w,d,radius,rotation,x:20,y:-100}
      const out = importDXF(await exportDXF([f]).text())[0]
      near(out.x,20); near(out.y,-100)
      if (w===2*radius&&d===w) assert.equal(out.shape,'circle')
      else {
        assert.equal(out.shape,'rect')
        near(out.radius,radius)
        near(out.w*out.d,w*d)
        near(out.w+out.d,w+d)
      }
    }
  }
  const polygon:Feature = {...base,shape:'polygon',radius:0,rotation:90,points:[[-.5,-.5],[.1,.25],[-.5,.5],[.5,.5],[.5,-.5]]}
  const p = importDXF(await exportDXF([polygon]).text())[0]
  assert.equal(p.shape,'polygon')
  near(p.w,polygon.d); near(p.d,polygon.w)
  console.log('Profile roundtrips passed')
  const external = importDXF(readFileSync(new URL('test-external.dxf', import.meta.url),'utf8'))
  console.table(external.map(f=>({shape:f.shape,x:f.x,y:f.y,w:f.w,d:f.d,n:f.points?.length})))
  assert.equal(external.length,7)
  assert.equal(external.filter(f=>f.shape==='rect').length,2)
  near(external[0].w,12.7)
  near(external[0].y,-25.4*3.75)
  assert.throws(()=>importDXF('0\nSECTION\n2\nENTITIES\n0\nLINE\n10\n1\n20\n2\n11\n3\n21\n4\n0\nEOF'))
  console.log('DXF imported 7 out of 7 real profiles')
}
test()
