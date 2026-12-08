import { _electron as electron } from 'playwright'
import { resolve, join } from 'node:path'
import { mkdirSync } from 'node:fs'
import assert from 'node:assert/strict'
const home=resolve('../.tmp/interaction-'+Date.now());mkdirSync(home,{recursive:true})
const app=await electron.launch({args:['.'],env:{...process.env,LUMINA_HOME:home,LUMINA_RECENT:join(home,'recent.json')}})
try {
 const page=await app.firstWindow();page.setDefaultTimeout(15000)
 await page.waitForFunction(()=>window.__lumina?.get().connected,null,{timeout:45000})
 const id=await page.evaluate(async()=>{const e=window.__lumina.engine;await e.exec('sequence.create',{name:'Interaction QA'});const r=await e.exec('graphic.create_text',{text:'Preview',at:'10s',duration:'5s'});window.__lumina.set({selectedClips:[r.clip_id],programTime:10*254016000000,pxPerSecond:100,scrollX:0});return r.clip_id})
 const ruler=page.locator('[data-ruler]');const b=await ruler.boundingBox()
 await page.mouse.move(b.x+b.width-2,b.y+8);await page.mouse.down()
 await page.waitForFunction(()=>window.__lumina.get().scrollX>100)
 console.log('right edge passed')
 await page.mouse.up()
 const before=await page.evaluate(()=>window.__lumina.get().scrollX)
 await page.waitForTimeout(120)
 assert.equal(await page.evaluate(()=>window.__lumina.get().scrollX),before)
 console.log('release passed')
 await page.mouse.move(b.x+1,b.y+8);await page.mouse.down()
 await page.waitForFunction(()=>window.__lumina.get().scrollX===0);await page.mouse.up()
 console.log('left edge passed')
 await page.evaluate(id=>window.__lumina.set({selectedClips:[id],programTime:10*254016000000}),id)
 await page.locator('.dv-tab').filter({hasText:/^(효과 컨트롤|Effect Controls)$/}).first().click()
 const lane=page.locator('.lm-ec .lane').first();await lane.waitFor();await lane.hover()
 await page.keyboard.down('Control');await page.mouse.wheel(0,1000);await page.keyboard.up('Control')
 const view=await page.evaluate(()=>window.__lumina.get().ecView)
 assert.ok(view.start>=10*254016000000 && view.end<=15*254016000000)
 console.log('PASS: edge scroll right/left, release stops scrolling, keyframe zoom limited to clip')
}catch(e){console.error(e);throw e}finally{await app.evaluate(({app})=>app.exit(0)).catch(()=>{});await app.close().catch(()=>{})}
