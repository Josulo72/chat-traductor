const {shim,read,qa,chromium}=require('./recovery.cjs')
const http=require('node:http'),path=require('node:path'),assert=require('node:assert/strict')
let old=true
const server=http.createServer((req,res)=>{
 const file=req.url.split('?')[0].slice(1)||'index.html'
 if(!['index.html','sw.js','manifest.webmanifest','calls.js','extra.js','languages.js','room-editor.js','mock.js'].includes(file)){res.writeHead(404);res.end();return}
 let body=file==='mock.js'?shim:read(old&&file==='sw.js'?'ca4749f':'work',file)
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
 await p.waitForFunction(async()=>navigator.serviceWorker.controller&&(await caches.keys()).includes('chat-shell-v10'))
 await p.evaluate(()=>caches.open('fixture-independent'))
 old=false
 await p.goto(url);await p.waitForSelector('#messages .bubble')
 await p.waitForFunction(async()=>navigator.serviceWorker.controller&&(await caches.keys()).includes('chat-shell-v11'))
 await p.waitForFunction(async()=>!(await caches.has('chat-shell-v10')))
 await p.reload();await p.waitForSelector('#draft')
 console.log(await p.evaluate(async()=>[localStorage.fixture,await caches.keys(),!!navigator.serviceWorker.controller]))
 assert(await p.evaluate(async()=>localStorage.fixture==='saved'&&await caches.has('fixture-independent')&&!!navigator.serviceWorker.controller))
 assert.equal(await p.locator('#adminSecret').count(),0)
 console.log('PASS active SW v10 to v11, owner fixture at root, retained storage and unrelated cache')
 }finally{await b.close()}
}
run().catch(e=>{console.error(e.message.slice(0,300));process.exitCode=1}).finally(()=>server.close())
