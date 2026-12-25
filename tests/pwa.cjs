const {shim,read,qa,chromium}=require('./recovery.cjs')
const http=require('node:http'),path=require('node:path'),assert=require('node:assert/strict')
let old=true,offline=false,revision=1
const server=http.createServer((req,res)=>{
 if(offline){req.socket.destroy();return}
 const file=req.url.split('?')[0].slice(1)||'index.html'
 if(!['index.html','sw.js','manifest.webmanifest','calls.js','extra.js','languages.js','room-editor.js','mock.js'].includes(file)){res.writeHead(404);res.end();return}
 let body=file==='mock.js'?shim:read(old&&file==='sw.js'?'ca4749f':'work',file)
 if(file==='calls.js')body+='\n// revision '+revision
 if(file==='index.html')body=old?'<script>localStorage.setItem("fixture","saved");navigator.serviceWorker.register("./sw.js")</script>':body.replace(/^const (API|KEY)\s*=.*$/gm,"const $1='fixture';").replace(/https:\/\/cdn\.jsdelivr\.net[^']+supabase-js[^']+/g,'./mock.js').replace('<head>','<head><script>window.mode=localStorage.fixture</script>')
 res.writeHead(200,{'Cache-Control':'no-store','Content-Type':file.endsWith('.js')?'text/javascript':file==='index.html'?'text/html; charset=utf-8':'application/json','Content-Security-Policy':"default-src 'self' 'unsafe-inline' blob: data:"})
 res.end(body)
})
async function run(){
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
 const b=await chromium.launch({executablePath:process.env.CHAT_QA_BROWSER||path.join(qa,'standalone/chrome-win/headless_shell.exe'),args:['--disable-background-networking','--disable-sync','--disable-component-update']})
 try{
 const p=await b.newPage({viewport:{width:390,height:844},serviceWorkers:'allow'})
 p.setDefaultTimeout(9000)
 const url='http://127.0.0.1:'+server.address().port+'/'
 await p.goto(url)
 async function activated(version,previous){
  const limit=Date.now()+15000
  while(Date.now()<limit){
   const ready=await p.evaluate(async ([name,old])=>{
    const reg=await navigator.serviceWorker.getRegistration()
    const keys=await caches.keys()
    return reg?.active?.state==='activated'&&!!navigator.serviceWorker.controller&&keys.includes(name)&&!keys.includes(old)
   },[version,previous])
   if(ready)return
   await p.waitForTimeout(100)
  }
  throw Error('Activation timed out: '+version)
 }
 await activated('chat-shell-v10',null)
 await p.evaluate(()=>caches.open('fixture-independent'))
 old=false
 await p.goto(url);await p.waitForSelector('#messages .bubble')
 await activated('chat-shell-v12','chat-shell-v10')
 assert(await p.evaluate(()=>caches.has('fixture-independent')))
 await p.reload();await p.waitForSelector('#draft')
 console.log(await p.evaluate(async()=>[localStorage.fixture,await caches.keys(),!!navigator.serviceWorker.controller]))
 assert(await p.evaluate(async()=>localStorage.fixture==='saved'&&await caches.has('fixture-independent')&&!!navigator.serviceWorker.controller))
 assert.equal(await p.locator('#adminSecret').count(),0)
 console.log('PASS active SW v10 to v12, owner fixture at root, retained storage and unrelated cache')
 const scripts=['calls.js','extra.js','languages.js','room-editor.js']
 revision=2
 assert((await p.evaluate(()=>fetch('calls.js').then(r=>r.text()))).includes('// revision 2'))
 offline=true
 await p.context().setOffline(true)
 const results=await p.evaluate(files=>Promise.all(files.map(async file=>{
  try{return (await fetch(file,{cache:'no-store'})).ok}catch{return false}
 })),scripts)
 console.log('Offline modules',Object.fromEntries(scripts.map((s,i)=>[s,results[i]])))
 assert(results.every(Boolean))
 assert((await p.evaluate(()=>fetch('calls.js').then(r=>r.text()))).includes('// revision 2'))
 await p.reload({waitUntil:'domcontentloaded'})
 await p.waitForSelector('#app button')
 assert.equal(await p.innerText('#app button'),'Reintentar')
 assert.equal(await p.locator('.bubble,#adminSecret').count(),0)
 const paths=await p.evaluate(async()=>Promise.all((await (await caches.open('chat-shell-v12')).keys()).map(r=>new URL(r.url).pathname)))
 assert(!paths.includes('/mock.js'))
 offline=false
 await p.context().setOffline(false)
 await p.click('#app button')
 await p.waitForSelector('#messages .bubble')
 assert.equal(await p.evaluate(()=>localStorage.fixture),'saved')
 console.log('PASS offline reload, module refresh, unavailable backend, retry and recognized owner')
 }finally{await b.close()}
}
run().catch(e=>{console.error(e.message.slice(0,300));process.exitCode=1}).finally(()=>server.close())
