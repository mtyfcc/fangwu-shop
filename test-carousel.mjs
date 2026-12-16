import {chromium} from 'playwright'
import assert from 'node:assert/strict'
const browser=await chromium.launch()
try{
const page=await browser.newPage()
const open=async()=>{await page.goto('http://127.0.0.1:9743/#home');await page.locator('.hero a').waitFor()}
await open()
const href=()=>page.locator('.hero a').getAttribute('href')
assert.equal(await href(),'#item/5')
await page.waitForFunction(()=>document.querySelector('.hero a')?.hash==='#item/2',null,{timeout:7000})
await page.locator('.playback').click()
await page.mouse.move(0,0)
await page.waitForTimeout(5300)
assert.equal(await href(),'#item/2')
await page.locator('.next').focus()
await page.keyboard.press('ArrowRight')
assert.equal(await href(),'#item/4')
await page.locator('.hero a').click()
await page.locator('.detail').waitFor()
assert.match(await page.locator('.detail h1').innerText(),/腕表/)
await page.emulateMedia({reducedMotion:'reduce'})
await open()
assert.equal(await page.locator('.playback').getAttribute('aria-label'),'继续轮播')
for (const width of [320,390,520,640,768,1024,1280]){
await page.setViewportSize({width,height:844})
for(const n of [5,2,4]){
assert.equal(await href(),'#item/'+n)
const ok=await page.evaluate(()=>document.documentElement.scrollWidth===innerWidth&&document.querySelector('.hero h1').scrollWidth<=document.querySelector('.hero h1').clientWidth)
assert.ok(ok, 'overflow at '+width+' slide '+n)
await page.locator('.next').click()
}
}
await page.locator('.account').click()
const link=page.getByRole('link',{name:'立即注册'})
await link.focus()
assert.equal(await link.evaluate(a=>getComputedStyle(a).color),'rgb(16, 87, 189)')
await page.keyboard.press('Enter')
await page.getByText('去登录').waitFor()
console.log('carousel, reduced motion, keyboard, widths and links OK')
}finally{await browser.close()}
