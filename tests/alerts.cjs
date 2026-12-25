const {read,qa,chromium}=require('./recovery.cjs')
const path=require('node:path'),fs=require('node:fs'),assert=require('node:assert/strict')
const {createCipheriv,randomBytes}=require('node:crypto')
const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',Buffer.alloc(32,0x11),iv)
const story=Buffer.concat([iv,cipher.update(JSON.stringify(['a','b','c','d','e','f'])),cipher.final(),cipher.getAuthTag()]).toString('base64')
const mock=`export function createClient(){
 return {rpc(n){if(n==='kopru_me')return {data:'synthetic'};return {abortSignal:()=>({data:{online:window.onlineTest}})}},
 from(t){return {select(){return this},gt(k,v){this.last=v;return this},eq(){return this},in(){return this},order(){return this},limit(){
 return {data:t==='kopru_messages'&&window.arrival&&!this.last?[{id:1,sender:'es',original:'prueba',translation:'اختبار',created_at:new Date().toISOString()}]:[]}}}}}
}`
async function run(){
 const browser=await chromium.launch({executablePath:process.env.CHAT_QA_BROWSER||path.join(qa,'standalone/chrome-win/headless_shell.exe'),args:['--disable-background-networking','--disable-sync','--disable-component-update']})
 try{
 const p=await browser.newPage({viewport:{width:390,height:844},serviceWorkers:'block'})
 p.setDefaultTimeout(7500)
 p.on('pageerror',e=>console.log(e.name,e.message.slice(0,60)))
 await p.addInitScript(()=>{
 window.onlineTest=true;window.alertsPlayed=0;window.actions=[]
 const original=AudioBufferSourceNode.prototype.start
 AudioBufferSourceNode.prototype.start=function(...args){if(this.buffer?.duration>0)window.alertsPlayed++;return original.apply(this,args)}
 Object.defineProperty(navigator,'serviceWorker',{value:{register:async()=>{},ready:Promise.resolve({pushManager:{getSubscription:async()=>null,subscribe:async()=>({unsubscribe:async()=>true})}})}})
 Object.defineProperty(window,'Notification',{value:{requestPermission:async()=>'granted'}})
 window.PushManager??=class{}
 localStorage.setItem('kopru.photos2.ar','1')
 localStorage.setItem('kopru.access','1'.repeat(64))
 })
 await p.route('**/*',r=>{
 const u=new URL(r.request().url()),js=body=>r.fulfill({contentType:'text/javascript',headers:{'access-control-allow-origin':'*'},body})
 if(u.host==='cdn.jsdelivr.net')return js(mock)
 if(u.host!=='127.0.0.1:48973')return r.abort()
 if(u.pathname==='/functions/v1/kopru')return r.fulfill({json:{publicKey:'AQID',ok:true}})
 if(u.pathname==='/turco/')return r.fulfill({contentType:'text/html; charset=utf-8',body:read('work','turco/index.html')})
 if(u.pathname==='/turco/story-data.js')return js('export default '+JSON.stringify([story,story]))
 if(u.pathname==='/turco/message.wav')return r.fulfill({contentType:'audio/wav',body:fs.readFileSync('turco/message.wav')})
 if(/^\/turco\/(app|welcome|story-data|calls)\.js$/.test(u.pathname))return js(read('work',u.pathname.slice(1)).replace(/^const api=.*$/m,"const api=location.origin,key='test'"))
 return r.abort()})
 const actions=[]
 p.on('request',req=>{if(req.url().endsWith('/functions/v1/kopru'))actions.push(req.postDataJSON().action)})
 await p.goto('http://127.0.0.1:48973/turco/')
 await p.waitForSelector('#presence[data-state=online]',{state:'attached'})
 await p.evaluate(()=>{window.onlineTest=false;window.dispatchEvent(new Event('offline'))})
 await p.waitForSelector('#presence[data-state=offline]',{state:'attached'})
 console.log('PASS Arabic presence online/offline')
 if(await p.isVisible('#story[open]'))await p.click('#skip')
 await p.click('#options')
 await p.click('#alerts');await p.waitForFunction(()=>document.querySelector('#alertNote').textContent.length>0)
 assert(actions.includes('subscribe'));await p.click('#alerts');await p.waitForFunction(()=>!document.querySelector('#alerts').disabled);assert(actions.includes('unsubscribe'))
 console.log('PASS options, simulated push opt-in/out')
 await p.click('.dismiss')
 await p.evaluate(()=>{window.arrival=true;document.dispatchEvent(new Event('visibilitychange'))})
 await p.waitForSelector('#feed article');await p.waitForFunction(()=>window.alertsPlayed===1)
 console.log('PASS bubble and decoded notification audio started')
 }finally{await browser.close()}
}
run().catch(e=>{console.error(e.message.slice(0,230));process.exitCode=1})
