// Two isolated Chromium processes. Real WebRTC, synthetic devices, in-memory signaling.
const {read,qa,chromium,shim}=require('./recovery.cjs')
const path=require('node:path'),assert=require('node:assert/strict')
const processes=[],ice=[]
let call,sequence=0
function signal(who,op,v){
 switch(op){
 case 'chat_v2_start_call':
  assert.equal(v.p_room,'r');assert(!call)
  call={id:String(++sequence),caller_id:who,room_id:'r',kind:v.p_kind,offer:v.p_offer,status:'ringing',created_at:new Date().toISOString()}
  return call.id
 case 'chat_v2_answer_call':
  assert.equal(v.p_call,call.id);assert.notEqual(call.caller_id,who)
  Object.assign(call,{answer:v.p_answer,status:'active'});return true
 case 'chat_v2_finish_call':
  assert.equal(v.p_call,call.id);call=null;return true
 case 'chat_v2_calls':return call?[call]:[]
 case 'candidate':ice.push({...v,id:ice.length+1});return true
 case 'chat_v2_ice_candidates':return ice.filter(i=>i.call_id===call?.id&&i.sender_id!==who)
 default:throw Error('unknown signal')
 }
}
const adapter=shim.replace('export function createClient','function fixture')+`
export function createClient(...args){
 const client=fixture(...args),from=client.from,rpc=client.rpc
 const request=async(n,v)=>({data:await window.signal(n,v)})
 client.rpc=(n,v)=>n.endsWith('_call')?request(n,v):rpc(n,v)
 client.from=t=>!['chat_v2_calls','chat_v2_ice_candidates'].includes(t)?from(t):({
 select(){return this},eq(){return this},neq(){return this},in(){return this},order(){return this},
 limit(){return request(t,null)},insert(v){return request('candidate',v)}
 })
 return client
}`
async function page(mode){
 const browser=await chromium.launch({executablePath:process.env.CHAT_QA_BROWSER||path.join(qa,'standalone/chrome-win/headless_shell.exe'),args:['--disable-background-networking','--disable-sync','--disable-component-update','--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream','--autoplay-policy=no-user-gesture-required','--disable-features=WebRtcHideLocalIpsWithMdns']})
 processes.push(browser)
 const p=await browser.newPage({serviceWorkers:'block',viewport:{width:390,height:844}})
 p.setDefaultTimeout(18000)
 await p.exposeFunction('signal',(n,v)=>signal(mode==='guest'?'g':'o',n,v))
 await p.addInitScript(m=>{
 window.mode=m
 const Native=RTCPeerConnection
 window.RTCPeerConnection=class extends Native{constructor(){super({iceServers:[]});window.peer=this}}
 },mode)
 await p.route('**/*',r=>{
 const u=new URL(r.request().url()),js=body=>r.fulfill({contentType:'text/javascript',headers:{'access-control-allow-origin':'*'},body})
 if(u.host==='cdn.jsdelivr.net')return js(adapter)
 if(u.host!=='127.0.0.1:48973')return r.abort()
 if(u.pathname==='/')return r.fulfill({contentType:'text/html; charset=utf-8',body:read('work','index.html').replace(/^const (API|KEY)\s*=.*$/gm,"const $1='fixture';")})
 if(['/calls.js','/extra.js','/languages.js','/room-editor.js'].includes(u.pathname))return js(read('work',u.pathname.slice(1)))
 return r.fulfill({status:204})})
 await p.goto('http://127.0.0.1:48973/')
 await p.waitForSelector('.call-action:enabled')
 return p
}
async function run(){
 const a=await page('saved'),b=await page('guest')
 for(const [caller,callee,kind] of [[a,b,'audio'],[b,a,'video']]){
 await caller.locator('.call-action').nth(kind==='audio'?0:1).click()
 await callee.click('.call-box .green')
 for(const p of [caller,callee]){
 let measure
 const deadline=Date.now()+24000
 while(!measure&&Date.now()<deadline){
 await p.waitForTimeout(300)
 measure=await p.evaluate(async kind=>{
 if(window.peer?.connectionState!=='connected')return false
 const stats=[...(await peer.getStats()).values()].filter(s=>s.type==='inbound-rtp')
 const audio=stats.find(s=>s.kind==='audio'),video=stats.find(s=>s.kind==='video')
 if(!(audio?.bytesReceived>0&&audio.packetsReceived>3))return false
 if(kind==='video'&&!(video?.framesDecoded>1))return false
 return [audio.packetsReceived,video?.framesDecoded||0]
 },kind)
  }
 assert(measure,'no inbound RTP')
 console.log(kind,await p.evaluate(()=>window.mode),measure,'received audio packets / decoded video frames')
 }
 await caller.click('.call-box .red')
 await callee.waitForSelector('.call-overlay',{state:'detached'})
 assert(!call)
 console.log('PASS',kind,'both endpoints and hangup')
 }
}
run().catch(e=>{console.error(e.name,e.message.split('\n')[0].slice(0,120),call?.status,ice.length);process.exitCode=1}).finally(()=>Promise.all(processes.map(b=>b.close())))
