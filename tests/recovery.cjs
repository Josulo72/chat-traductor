// Local browser regression against Git snapshots. No external transport.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const qa=path.resolve('node_modules/br-qa')
const {chromium}=require(path.join(qa,'node_modules/playwright-core'))
const read=(rev,f)=>rev==='work'?fs.readFileSync(f,'utf8'):require('node:child_process').execFileSync('git',['show',rev+':'+f],{encoding:'utf8'})
const shim=`
export function createClient(a,b,opts){
 const user={id:window.mode==='guest'?'g':'o'}
 const ok=data=>({data})
 const room={id:'r',guest_id:'g',guest_name:'Sala',guest_lang:'pt-BR',active:true,translator:'deepl'}
 const messages=[{id:'m',room_id:'r',sender_id:'g',source_text:'origem',translated_text:'origen',status:'translated',created_at:new Date().toISOString()}]
 const blobs=new Map()
 let fn,call
 return {auth:{getSession:()=>ok({session:(opts?.auth?.storageKey?mode==='saved':mode!=='saved')?{user}:null})},
 storage:{from:()=>({upload(k,f){blobs.set(k,f);return ok(true)},download:k=>ok(blobs.get(k))})},
 functions:{invoke:()=>ok({providers:['deepl']})},rpc:(n,args)=>{if(n==='chat_v2_start_call')call={id:'test',room_id:'r',kind:args.p_kind,status:'ringing',caller_id:user.id};if(n==='chat_v2_finish_call')call=null;return ok(n==='chat_v2_start_call'?'test':n==='chat_v2_owner_name'?'Titular':null)},
 channel:()=>({on(a,b,f){fn=f;return this},subscribe(){return this}}),removeChannel(){},
 from(t){let fields='*'
 return {select(s){fields=s;return this},eq(){return this},order(){return this},in(){return this},limit(){return this},
 maybeSingle(){return ok(t==='chat_v2_config'?user.id==='o'?{owner_id:'o'}:null:Object.fromEntries(Object.entries(room).filter(([k])=>fields.includes(k))))},
 insert(m){if(t==='chat_v2_messages'){messages.unshift({...m,created_at:new Date().toISOString()});setTimeout(()=>fn?.({new:m}),10)}return {...ok(true),select(){return this},single:()=>ok({id:'m'})}},
 then(resolve){resolve(ok(t==='chat_v2_rooms'?[room]:t==='chat_v2_messages'?[...messages]:t==='chat_v2_calls'&&call?[call]:[]))}}}}
}`
async function main(){
 const desktop=process.argv.includes('--desktop')
 const browser=await chromium.launch({executablePath:process.env.CHAT_QA_BROWSER||path.join(qa,'standalone/chrome-win/headless_shell.exe'),args:['--disable-background-networking','--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream','--disable-sync','--disable-breakpad','--disable-component-update']})
 try{
 for(const [rev,mode] of [['77735de','legacy'],['528cc7b','legacy'],['ca4749f','legacy'],['ca4749f','saved'],['work','saved'],['work','legacy'],['work','guest']]){
 const c=await browser.newContext({viewport:desktop?{width:1280,height:840}:{width:390,height:844},serviceWorkers:'block'})
 const p=await c.newPage();p.setDefaultTimeout(10000)
 p.on('pageerror',e=>console.log('error',e.name,e.message.slice(0,90)))
 await p.addInitScript(m=>{window.mode=m;const Peer=RTCPeerConnection;window.RTCPeerConnection=class extends Peer{constructor(){super({iceServers:[]})}}},mode)
 await c.route('**/*',r=>{
 const u=new URL(r.request().url()),js=body=>r.fulfill({contentType:'text/javascript',headers:{'access-control-allow-origin':'*'},body})
 if(u.host==='cdn.jsdelivr.net')return js(shim)
 if(u.host!=='127.0.0.1:48973')return r.abort()
 if(u.pathname==='/')return r.fulfill({contentType:'text/html; charset=utf-8',body:read(rev,'index.html').replace(/^const (API|KEY)\s*=.*$/gm,"const $1='fixture';")})
 if(['/calls.js','/extra.js','/languages.js','/room-editor.js'].includes(u.pathname))return js(read(rev,u.pathname.slice(1)))
 return r.fulfill({status:204})})
 await p.goto('http://127.0.0.1:48973/')
 await p.waitForSelector('#draft,#entryNote,#adminSecret',{state:'attached'})
 await p.screenshot({path:path.join(qa,(desktop?'pc-':'')+rev+'-'+mode+'.png')})
 const visible=await p.isVisible('#draft')
 console.log(rev,mode,'draft',visible,'calls',await p.locator('.call-action:enabled').count())
 if(rev==='work'||rev==='77735de'||rev==='528cc7b'){
 assert(visible);await p.waitForSelector('#messages .bubble')
 assert.equal(await p.locator('.call-action:enabled').count(),2)
 assert(await p.isVisible('#attach'));assert(await p.isEnabled('.voice-button'))
 if(mode!=='guest'){await p.click('.original-toggle');assert(await p.isVisible('.original.on'))}
 if(desktop&&mode==='saved'){
 const video=await p.evaluate(async()=>{
  const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d')
  const stream=canvas.captureStream(10),rec=new MediaRecorder(stream,{mimeType:'video/webm'})
  const result=new Promise(resolve=>rec.ondataavailable=async e=>resolve(Array.from(new Uint8Array(await e.data.arrayBuffer()))))
  rec.start()
  for(let i=0;i<6;i++){ctx.fillRect(0,0,i*20,50);await new Promise(r=>setTimeout(r,110))}
  rec.stop();stream.getTracks().forEach(t=>t.stop());return result
 })
 const chooser=p.waitForEvent('filechooser');await p.click('#attach')
 await (await chooser).setFiles({name:'fixture.webm',mimeType:'video/webm',buffer:Buffer.from(video)})
 await p.waitForSelector('#messages video')
 await p.locator('#messages video').evaluate(el=>el.play())
 await p.waitForFunction(()=>document.querySelector('#messages video').currentTime>0)
 console.log('PASS desktop video attachment and playback')
 }
 if(!desktop&&(mode==='saved'||rev==='77735de')){
 await p.click('.voice-button');await p.waitForSelector('.voice-active');await p.waitForTimeout(900);await p.click('.voice-button')
 await p.waitForSelector('audio',{timeout:9500});await p.locator('audio').evaluate(el=>el.play());await p.waitForFunction(()=>document.querySelector('audio').currentTime>0)
 console.log('PASS audio record/play')
 for(const i of [0,1]){
 await p.locator('.call-action').nth(i).click();await p.waitForSelector('.call-box')
 const mute=p.locator('.call-box button').first(),label=await mute.textContent();await mute.click();assert.notEqual(await mute.textContent(),label)
 if(i){await p.locator('.call-box button').nth(1).click();assert.equal(await p.locator('.call-box video').last().evaluate(v=>v.srcObject.getVideoTracks()[0].enabled),false)}
 await p.click('.call-box .red');assert(!await p.isVisible('.call-box'))}
 console.log('PASS outgoing voice/video mute camera hangup')
 const chooser=p.waitForEvent('filechooser');await p.click('#attach')
 await (await chooser).setFiles({name:'test.png',mimeType:'image/png',buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64')})
 if(rev==='work'){
 await p.waitForSelector('#messages img');await p.waitForTimeout(300)
 assert(await p.isVisible('#messages img'));assert(await p.isVisible('#messages audio'))
 console.log('PASS attachment and cached audio')
 }else{await p.waitForTimeout(400);console.log('historical attachment after refresh',await p.isVisible('#messages img'))}
 }}
 await c.close()
 }
 }finally{await browser.close()}
}
module.exports={shim,read,qa,chromium}
if(require.main===module)main().catch(e=>{console.error(e.message.slice(0,350),e.stack.split('\n').filter(l=>l.includes('recovery.cjs')));process.exitCode=1})
