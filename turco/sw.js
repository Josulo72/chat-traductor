const cacheName='kopru-shell-6'
const shell=['./','./index.html','./app.js','./message.wav','./calls.js','./welcome.js','./story-data.js','./story.css','./manifest.webmanifest','./icon-180.png','./icon-192.png','./icon-512.png']
const urls=new Set(shell.map(p=>new URL(p,self.registration.scope).href))
self.addEventListener('install',e=>e.waitUntil(caches.open(cacheName).then(c=>c.addAll(shell)).then(()=>self.skipWaiting())))
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()))
self.addEventListener('fetch',e=>{
 const url=new URL(e.request.url)
 url.hash=''
 if(e.request.method!=='GET'||!urls.has(url.href))return
 e.respondWith(fetch(e.request).catch(async()=> (await caches.open(cacheName)).match(url.href)))
})

self.addEventListener('push',event=>{
 event.waitUntil((async()=>{
  const ar=event.data?.json()?.lang==='ar'
  const pages=await self.clients.matchAll({type:'window'})
  if(pages.some(p=>p.visibilityState==='visible'&&p.url.startsWith(self.registration.scope)))return
  await self.registration.showNotification(ar?'رسالة جديدة':'Nuevo mensaje',{
   lang:ar?'ar':'es',dir:ar?'rtl':'ltr',icon:'./icon-192.png',tag:'private-chat',renotify:true
  })
 })())
})
self.addEventListener('notificationclick',event=>{
 event.notification.close()
 event.waitUntil((async()=>{
  const pages=await self.clients.matchAll({type:'window'})
  const page=pages.find(p=>p.url.startsWith(self.registration.scope))
  if(page)return page.focus()
  return self.clients.openWindow(self.registration.scope)
 })())
})
