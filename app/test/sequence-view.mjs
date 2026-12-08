import { _electron as electron } from 'playwright'
import { resolve, join } from 'node:path'
import { mkdirSync } from 'node:fs'
import assert from 'node:assert/strict'
const home=resolve('../.tmp/sequence-view-'+Date.now());mkdirSync(home,{recursive:true})
const app=await electron.launch({args:['.'],env:{...process.env,LUMINA_HOME:home,LUMINA_RECENT:join(home,'recent.json')}})
try {
 const page=await app.firstWindow();page.setDefaultTimeout(15000)
 await page.waitForFunction(()=>window.__lumina?.get().connected)
 const result=await page.evaluate(async()=>{
  const {engine:e,get,set}=window.__lumina, T=254016000000
  const settle=async()=>{await new Promise(r=>setTimeout(r,150))}
  const long=(await e.exec('sequence.create',{name:'Long'})).sequence_id
  await e.exec('graphic.create_text',{text:'Long',at:'0s',duration:'900s'})
  await settle()
  set({programTime:600*T,scrollX:58000,pxPerSecond:100})
  const short=(await e.exec('sequence.create',{name:'Short'})).sequence_id
  await e.exec('sequence.set_active',{sequence_id:short})
  await settle()
  const initial={time:get().programTime,scroll:get().scrollX}
  await e.exec('graphic.create_text',{text:'Short',at:'0s',duration:'40s'})
  await settle()
  set({programTime:12*T,scrollX:100,pxPerSecond:50})
  await e.exec('sequence.set_active',{sequence_id:long})
  await settle()
  const restoredLong={time:get().programTime,scroll:get().scrollX,zoom:get().pxPerSecond}
  await e.exec('sequence.set_active',{sequence_id:short})
  await settle()
  const restoredShort={time:get().programTime,scroll:get().scrollX,zoom:get().pxPerSecond}
  await new Promise(r=>setTimeout(r,400))
  const snap=await e.call('snapshot')
  return {initial,restoredLong,restoredShort,engineTime:snap.document.sequences[short].playhead}
 })
 assert.deepEqual(result.initial,{time:0,scroll:0})
 assert.deepEqual(result.restoredLong,{time:600*254016000000,scroll:58000,zoom:100})
 assert.deepEqual(result.restoredShort,{time:12*254016000000,scroll:100,zoom:50})
 assert.equal(result.engineTime,12*254016000000)
 console.log('PASS sequence-specific position/zoom/scroll and engine playhead after rapid switching')
}finally{await app.evaluate(({app})=>app.exit(0)).catch(()=>{});await app.close().catch(()=>{})}
