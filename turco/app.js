import {setupCalls} from './calls.js'
const $=s=>document.querySelector(s)
const api='https://zcxvvjjxfhynduyysqvl.supabase.co',key='eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InpjeHZ2amp4Zmh5bmR1eXlzcXZsIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODY0NDA4NDUsImV4cCI6MjEwMjAxNjg0NX0.tPTkUF62cd2tZGLcmBNJLv7AhS24G_tsBx2yE5Ic_LQ'
import {access,showStory,requestLink} from './welcome.js'
const token=access()
const hint=$('#hint'),feed=$('#feed'),draft=$('#draft'),send=$('#send'),status=$('#status')
const headers={apikey:key,Authorization:'Bearer '+key,'x-kopru':token,'Content-Type':'application/json'}
let lang,db,recording,busy=false,last=0,loading=false
const t=(es,ar)=>lang==='es'?es:ar
const fail=()=>status.textContent=t('No se ha podido enviar. Vuelve a intentarlo.','تعذر الإرسال. حاولي مرة أخرى.')
async function edge(payload){
 const res=await fetch(api+'/functions/v1/kopru',{method:'POST',headers,body:JSON.stringify(payload)})
 if(!res.ok)throw Error(String(res.status))
 return res.json()
}
function icon(el,label,path){
 el.title=label;el.setAttribute('aria-label',label)
 el.innerHTML='<svg width="21" height="21" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.8" fill="none" stroke-linecap="round" stroke-linejoin="round"><path d="'+path+'"/></svg>'
}
let sound,clip,initialSync=true
function enableSound(){
 if(sound?.state==='running'&&clip)return
 try{
  sound??=new AudioContext()
  sound.resume().catch(()=>{})
  clip??=fetch('./message.wav').then(r=>r.arrayBuffer()).then(b=>sound.decodeAudioData(b)).catch(()=>{clip=null})
 }catch{}
}
async function playAlert(){
 if(document.hidden||sound?.state!=='running')return
 const buffer=await clip
 if(!buffer)return
 const source=sound.createBufferSource()
 source.buffer=buffer
 source.connect(sound.destination)
 source.start()
}
function setupAlerts(){
 for(const event of ['pointerup','keydown','click'])document.addEventListener(event,enableSound)
 const button=$('#alerts'),note=$('#alertNote')
 const supported='Notification' in window && 'PushManager' in window && 'serviceWorker' in navigator
 let registration,subscription,publicKey
 function label(){
  button.textContent=subscription?t('Desactivar notificaciones','إيقاف الإشعارات'):t('Activar notificaciones','تفعيل الإشعارات')
 }
 label()
 const unavailable=t('Avisos no disponibles. En iPhone, añade el chat a la pantalla de inicio y ábrelo desde allí.','الإشعارات غير متاحة. على آيفون، أضيفي المحادثة إلى الشاشة الرئيسية وافتحيها من هناك.')
 const failed=t('No se pudo configurar el aviso. Inténtalo de nuevo.','تعذر إعداد الإشعارات. حاولي مجدداً.')
 async function prepare(){
  registration=await navigator.serviceWorker.ready
  subscription=await registration.pushManager.getSubscription()
  label()
  if(!subscription){
   const key=(await edge({action:'push-key'})).publicKey
   publicKey=Uint8Array.from(atob(key.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0))
  }
 }
 if(supported)prepare().catch(()=>{note.textContent=failed})
 async function disable(){
  if(!subscription)return
  await edge({action:'unsubscribe',subscription})
  await subscription.unsubscribe()
  subscription=null
  label()
 }
 button.onclick=async()=>{
  if(!supported){note.textContent=unavailable;return}
  button.disabled=true
  try{
   if(subscription){
    await disable()
    note.textContent=t('Notificaciones desactivadas.','تم إيقاف الإشعارات.')
    await prepare()
    return
   }
   if(await Notification.requestPermission()!=='granted'){
    note.textContent=t('Permite los avisos en los ajustes del navegador.','اسمحي بالإشعارات في إعدادات المتصفح.')
    return
   }
   if(!publicKey)await prepare()
   const sub=await registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:publicKey})
   try{await edge({action:'subscribe',subscription:sub})}catch(e){await sub.unsubscribe();throw e}
   subscription=sub
   label()
   note.textContent=t('Avisos activados en este dispositivo.','تم تفعيل الإشعارات على هذا الجهاز.')
  }catch{note.textContent=failed}finally{button.disabled=false}
 }
 $('#forget').addEventListener('click',async e=>{
  if(!supported)return
  e.stopImmediatePropagation()
  try{
   subscription=await (await navigator.serviceWorker.ready).pushManager.getSubscription()
   await disable()
  }catch{await subscription?.unsubscribe().catch(()=>{})}
  $('#forget').onclick()
 },true)
}
function startPresence(){
 const label=$('#presence')
 const format=new Intl.DateTimeFormat(lang,{dateStyle:'short',timeStyle:'short'})
 let seq=0
 function show(state,text){
  if(label.textContent!==text)label.textContent=text
  label.dataset.state=state
 }
 async function refresh(){
  const current=++seq
  if(document.hidden)return
  try{
   if(!navigator.onLine)throw Error()
   const {data,error}=await db.rpc('kopru_heartbeat').abortSignal(AbortSignal.timeout(5000))
   if(current!==seq)return
   if(error||!data)throw Error()
   if(data.online)return show('online',t('En línea','متصل الآن'))
   const offline=t('Desconectada','غير متصل')
   show('offline',data.last_seen?offline+t(' · Últ. vez ',' · آخر ظهور ')+format.format(new Date(data.last_seen)):offline)
  }catch{
   if(current===seq)show('unknown',t('Estado no disponible','الحالة غير متاحة'))
  }
 }
 document.addEventListener('visibilitychange',refresh)
 window.addEventListener('online',refresh)
 window.addEventListener('offline',refresh)
 window.addEventListener('pageshow',e=>{if(e.persisted)refresh()})
 refresh()
 setInterval(refresh,6000)
}
async function start(){
 if(!/^[a-f0-9]{64}$/.test(token)){requestLink();return}
 const {createClient}=await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.57.0/+esm')
 db=createClient(api,key,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},global:{headers:{'x-kopru':token}}})
 const {data:id,error}=await db.rpc('kopru_me')
 if(error)throw error
 if(!id){requestLink(true);return}
 lang=id==='90ef67b8-a76f-4f2a-80ad-3cc8ec7c48dc'?'es':'ar'
 document.documentElement.lang=lang
 document.documentElement.dir=lang==='ar'?'rtl':'ltr'
 $('#brand h1').textContent=t('Yasmine','Köprü')
 startPresence()
 setupAlerts()
 showStory(token,lang,t).catch(console.error)
 $('#sub').textContent=t('Español → العربية','العربية ← الإسبانية')
 $('h2').textContent=t('Hola, Yasmine','مرحباً ياسمين')
 hint.textContent=t('Escribe en español. Yasmine lo leerá en árabe.','اكتبي بالعربية وستُترجم رسالتك إلى الإسبانية.')
 draft.placeholder=t('Escribe en español…','اكتبي بالعربية…')
 draft.setAttribute('aria-label',draft.placeholder)
 $('footer').hidden=false
 icon($('#add'),t('Foto o vídeo','صورة أو فيديو'),'M12 4v16M4 12h16')
 icon(send,t('Enviar','إرسال'),'M3 3l18 9-18 9 3-9zM6 12h15')
 mic()
 setupCalls({db,getRoom:()=>({id:'e8015afb-9e5f-42d9-af46-1a707b6cc8f1',guest_id:'4a732f02-79b5-4860-8553-1abfad2ea145',active:true}),getUser:()=>({id}),getOtherName:()=>$('#brand h1').textContent,t})
 const buttons=document.querySelectorAll('.call-action')
 icon(buttons[0],t('Llamada de voz','مكالمة صوتية'),'M4 3h4l2 5-3 2q2 5 7 7l2-3 5 2v4q-1 2-5 1Q5 18 3 7q-1-3 1-4Z')
 icon(buttons[1],t('Videollamada','مكالمة فيديو'),'M4 5h10q2 0 2 2v10q0 2-2 2H4q-2 0-2-2V7q0-2 2-2ZM16 10l6-4v12l-6-4')
 await sync();setInterval(()=>{if(!document.hidden)sync()},2500)
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)sync()})
}
const add=(root,tag,value)=>{const el=document.createElement(tag);if(value)el.textContent=value;root.append(el);return el}
async function media(box,path){
 const kind=/\.(ogg|m4a|mp3)$/.test(path)||path.endsWith('.webm')&&path.includes('/audio-')?'audio':/\.(mov|mp4|webm)$/.test(path)?'video':'img'
 try{
 const {url}=await edge({action:'read',path})
 const el=add(box,kind);el.controls=true;el.playsInline=true;el.src=url
 if(kind==='img'){el.alt=t('Foto','صورة');el.onclick=()=>window.open(url,'_blank','noopener')}
 el.onloadedmetadata=el.onload=()=>{if(feed.lastChild===box.parentNode)feed.scrollTop=feed.scrollHeight}
 }catch{add(box,'span',t('Archivo no disponible','تعذر فتح الملف'))}
}
async function sync(){
 if(loading)return
 loading=true
 try{
 let q=db.from('kopru_messages').select('*').gt('id',last).order('id',{ascending:!!last}).limit(250)
 const {data,error}=await q
 if(error)throw error
 if(status.dataset.off){status.textContent='';delete status.dataset.off}
 const firstSync=initialSync;initialSync=false
 if(!data.length)return
 if(!firstSync&&data.some(m=>(m.sender==="es"?"es":"ar")!==lang))playAlert()
 if(!last)data.reverse()
 const bottom=feed.scrollHeight-feed.scrollTop-feed.clientHeight<90
 $('#intro').hidden=true
 for(const m of data){
 const mine=(m.sender==='es'?'es':'ar')===lang,box=add(feed,'article')
 if(mine)box.className='mine'
 if(m.media){const frame=add(box,'div');media(frame,m.media)}
 else{
 add(box,'div',mine?m.original:m.translation).dir='auto'
 const d=add(box,'details')
 add(d,'summary',mine?t('Ver traducción','عرض الترجمة'):t('Ver original','عرض الأصل'))
 add(d,'div',mine?m.translation:m.original).lang=lang==='es'?'ar':'es'
 }
 add(box,'time',new Date(m.created_at).toLocaleTimeString(lang,{hour:'2-digit',minute:'2-digit'}))
 last=m.id
 }
 if(bottom||(data.at(-1).sender==='es'?'es':'ar')===lang)feed.scrollTop=feed.scrollHeight
 }catch{status.dataset.off='1';status.textContent=t('Reconectando…','جارٍ إعادة الاتصال…')}finally{loading=false}
}
function lock(v){busy=v;send.disabled=$('#add').disabled=$('#rec').disabled=v}
$('form').onsubmit=async e=>{
 e.preventDefault();const text=draft.value.trim();if(!text||busy||recording)return
 lock(true);status.textContent=t('Traduciendo…','جارٍ الترجمة…')
 try{await edge({action:'send',text});if(draft.value.trim()===text)draft.value='';status.textContent='';await sync()}catch{fail()}finally{lock(false)}
}
draft.onkeydown=e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();$('form').requestSubmit()}}
$('#add').onclick=()=>$('#file').click()
$('#file').onchange=e=>{const f=e.target.files[0];e.target.value='';if(f)upload(f)}
async function upload(f){
 const mime=f.type.split(';')[0],ext={'image/jpeg':'jpg','image/png':'png','image/webp':'webp','image/gif':'gif','video/webm':'webm','video/mp4':'mp4','video/quicktime':'mov','audio/ogg':'ogg','audio/mp4':'m4a','audio/webm':'webm'}[mime]
 if(!ext||!f.size||f.size>26214400){status.textContent=t('Formato no válido o más de 25 MB.','الملف غير صالح أو يتجاوز 25 ميغابايت.');return}
 lock(true);status.textContent=t('Enviando…','جارٍ الإرسال…')
 try{
 const {path,token:sign}=await edge({action:'upload',ext,audio:mime.startsWith('audio/')})
 const {error}=await db.storage.from('kopru-private').uploadToSignedUrl(path,sign,f,{contentType:mime})
 if(error)throw error
 await edge({action:'attach',path});status.textContent='';await sync()
 }catch{fail()}finally{lock(false)}
}
function mic(){icon($('#rec'),t('Grabar audio','تسجيل صوتي'),'M9 5a3 3 0 1 1 6 0v7a3 3 0 1 1-6 0zM5 11a7 7 0 0 0 14 0M12 18v4M9 22h6')}
$('#rec').onclick=async()=>{
 if(recording){recording.stop();return}
 let stream
 try{
 stream=await navigator.mediaDevices.getUserMedia({audio:true})
 const chunks=[],r=new MediaRecorder(stream)
 recording=r;$('#rec').classList.add('live');icon($('#rec'),t('Parar y enviar','إيقاف وإرسال'),'M6 6H18V18H6Z')
 $('#add').disabled=send.disabled=true
 status.textContent=t('Grabando · Pulsa ■ para enviar','جارٍ التسجيل · اضغطي على ■ للإرسال')
 r.ondataavailable=e=>chunks.push(e.data)
 r.onstop=()=>{stream.getTracks().forEach(x=>x.stop());recording=null;mic();$('#rec').classList.remove('live');lock(false);upload(new Blob(chunks,{type:r.mimeType.split(';')[0]}))}
 r.start()
 }catch{stream?.getTracks().forEach(x=>x.stop());recording=null;lock(false);mic();status.textContent=t('Micrófono no disponible','الميكروفون غير متاح')}
}
start().catch(()=>{hint.textContent='Sin conexión · لا يوجد اتصال';window.addEventListener('online',()=>location.reload(),{once:true})})
