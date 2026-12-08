import { _electron as electron } from 'playwright'
import { resolve, join } from 'node:path'
import { mkdirSync } from 'node:fs'
import assert from 'node:assert/strict'
const home=resolve('../.tmp/templates-ui-'+Date.now()); mkdirSync(home,{recursive:true})
const app=await electron.launch({... (process.env.LUMINA_TEST_EXE ? {executablePath:process.env.LUMINA_TEST_EXE,args:[]} : {args:['.']}),env:{...process.env,LUMINA_HOME:home,LUMINA_RECENT:join(home,'recent.json')}})
try {
 const page=await app.firstWindow()
 await page.waitForFunction(()=>window.__lumina?.get().connected,null,{timeout:45000})
 await page.evaluate(async()=>{const e=window.__lumina.engine; await e.exec('sequence.create',{name:'Template QA'});for(const path of ['D:/유튜브 채널/Asset/Style/쇼츠 기본 자막.mogrt','D:/유튜브 채널/Asset/Style/쇼츠 타이틀.mogrt']) await e.exec('asset.add',{kind:'template',path})})
 await page.locator('.dv-tab').filter({hasText:/^(그래픽 템플릿|Graphic Templates)$/}).first().click()
 await page.locator('.template-card img').first().waitFor()
 assert.equal(await page.locator('.template-card').count(),2)
 await page.locator('.template-card').filter({hasText:'쇼츠 타이틀'}).click()
 await page.waitForFunction(()=>document.querySelector('.template-details button')?.disabled===false)
 assert.match(await page.locator('.template-details').innerText(),/메인 타이틀/)
 await page.getByLabel('템플릿 검색').fill('기본');assert.equal(await page.locator('.template-card').count(),1)
 await page.getByLabel('템플릿 검색').fill('')
 await page.locator('.template-browser').evaluate(el => el.scrollTop = 0)
 await page.screenshot({path:join(home,'cards.png')})
 await page.getByRole('button',{name:'재생헤드에 배치',exact:true}).click()
 await page.waitForFunction(()=>{const d=window.__lumina.get().doc,s=d.sequences[d.active_sequence_id];return Object.values(s.tracks).some(t=>Object.values(t.clips).some(c=>c.graphic))})
 await page.screenshot({path:join(home,'templates.png')});console.log('PASS thumbnails, parsing, search, placement:',join(home,'templates.png'))
}finally{await app.close()}
