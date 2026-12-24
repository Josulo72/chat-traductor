const cacheName='kopru-shell-5'
const shell=['./','./index.html','./app.js','./calls.js','./welcome.js','./story-data.js','./story.css','./manifest.webmanifest','./icon-180.png','./icon-192.png','./icon-512.png']
const urls=new Set(shell.map(p=>new URL(p,self.registration.scope).href))
self.addEventListener('install',e=>e.waitUntil(caches.open(cacheName).then(c=>c.addAll(shell)).then(()=>self.skipWaiting())))
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()))
self.addEventListener('fetch',e=>{
 const url=new URL(e.request.url)
 url.hash=''
 if(e.request.method!=='GET'||!urls.has(url.href))return
 e.respondWith(fetch(e.request).catch(async()=> (await caches.open(cacheName)).match(url.href)))
})
