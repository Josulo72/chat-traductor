import {setupCalls} from './calls.js'
const $=s=>document.querySelector(s)
let seed=177
const rand=()=> (seed=seed*16807%2147483647)/2147483647
for(let i=0;i<125;i++){
 $('#stars').insertAdjacentHTML('beforeend','<circle cx="'+rand()*800+'" cy="'+rand()*250+'" r="'+(rand()*1.3+.3)+'" opacity="'+rand()+'"/>')
 const y=445+rand()*190,w=rand()*68+5,x=i%3?rand()*800:400+(rand()-.5)*(y-340)-w/2
 $('#waves').insertAdjacentHTML('beforeend','<path stroke="'+(Math.abs(x-380)<70?'#ffcb81':'#ff8794')+'" opacity="'+(.8-(y-445)/310)+'" stroke-width="'+(1+rand()*3)+'" d="M'+x+' '+y+'h'+w+'"/>')
}
const api='https://zcxvvjjxfhynduyysqvl.supabase.co',key='eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InpjeHZ2amp4Zmh5bmR1eXlzcXZsIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODY0NDA4NDUsImV4cCI6MjEwMjAxNjg0NX0.tPTkUF62cd2tZGLcmBNJLv7AhS24G_tsBx2yE5Ic_LQ'
import {access,showStory,requestLink} from './welcome.js'
const token=access()
const hint=$('#hint'),feed=$('#feed'),draft=$('#draft'),send=$('#send'),status=$('#status')
const headers={apikey:key,Authorization:'Bearer '+key,'x-kopru':token,'Content-Type':'application/json'}
let lang,db,recording,busy=false,last=0,loading=false
const t=(es,tr)=>lang==='es'?es:tr
const fail=()=>status.textContent=t('No se ha podido enviar. Vuelve a intentarlo.','Gönderilemedi. Tekrar dene.')
async function edge(payload){
 const res=await fetch(api+'/functions/v1/kopru',{method:'POST',headers,body:JSON.stringify(payload)})
 if(!res.ok)throw Error(String(res.status))
 return res.json()
}
function icon(el,label,path){
 el.title=label;el.setAttribute('aria-label',label)
 el.innerHTML='<svg width="21" height="21" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.8" fill="none" stroke-linecap="round" stroke-linejoin="round"><path d="'+path+'"/></svg>'
}
async function start(){
 if(!/^[a-f0-9]{64}$/.test(token)){requestLink();return}
 const {createClient}=await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.57.0/+esm')
 db=createClient(api,key,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},global:{headers:{'x-kopru':token}}})
 const {data:id,error}=await db.rpc('kopru_me')
 if(error)throw error
 if(!id){requestLink(true);return}
 lang=id==='90ef67b8-a76f-4f2a-80ad-3cc8ec7c48dc'?'es':'tr'
 document.documentElement.lang=lang
 showStory(token,lang,t).catch(console.error)
 $('#sub').textContent=t('Español → Türkçe','Türkçe → Español')
 $('h2').textContent=t('Hola, merhaba','Merhaba, hola')
 hint.textContent=t('Escribe en español. Ella lo leerá en turco.','Türkçe yaz. Mesajın İspanyolcaya çevrilecek.')
 draft.placeholder=t('Escribe en español…','Türkçe yaz…')
 draft.setAttribute('aria-label',draft.placeholder)
 $('footer').hidden=false
 icon($('#add'),t('Foto o vídeo','Fotoğraf veya video'),'M12 4v16M4 12h16')
 icon(send,t('Enviar','Gönder'),'M3 3l18 9-18 9 3-9zM6 12h15')
 mic()
 setupCalls({db,getRoom:()=>({id:'e8015afb-9e5f-42d9-af46-1a707b6cc8f1',guest_id:'4a732f02-79b5-4860-8553-1abfad2ea145',active:true}),getUser:()=>({id}),getOtherName:()=>t('Türkçe','Español'),t})
 const buttons=document.querySelectorAll('.call-action')
 icon(buttons[0],t('Llamada de voz','Sesli arama'),'M4 3h4l2 5-3 2q2 5 7 7l2-3 5 2v4q-1 2-5 1Q5 18 3 7q-1-3 1-4Z')
 icon(buttons[1],t('Videollamada','Görüntülü arama'),'M4 5h10q2 0 2 2v10q0 2-2 2H4q-2 0-2-2V7q0-2 2-2ZM16 10l6-4v12l-6-4')
 await sync();setInterval(()=>{if(!document.hidden)sync()},2500)
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)sync()})
}
const add=(root,tag,value)=>{const el=document.createElement(tag);if(value)el.textContent=value;root.append(el);return el}
async function media(box,path){
 const kind=/\.(ogg|m4a|mp3)$/.test(path)||path.endsWith('.webm')&&path.includes('/audio-')?'audio':/\.(mov|mp4|webm)$/.test(path)?'video':'img'
 try{
 const {url}=await edge({action:'read',path})
 const el=add(box,kind);el.controls=true;el.playsInline=true;el.src=url
 if(kind==='img'){el.alt=t('Foto','Fotoğraf');el.onclick=()=>window.open(url,'_blank','noopener')}
 el.onloadedmetadata=el.onload=()=>{if(feed.lastChild===box.parentNode)feed.scrollTop=feed.scrollHeight}
 }catch{add(box,'span',t('Archivo no disponible','Dosya açılamadı'))}
}
async function sync(){
 if(loading)return
 loading=true
 try{
 let q=db.from('kopru_messages').select('*').gt('id',last).order('id',{ascending:!!last}).limit(250)
 const {data,error}=await q
 if(error)throw error
 if(status.dataset.off){status.textContent='';delete status.dataset.off}
 if(!data.length)return
 if(!last)data.reverse()
 const bottom=feed.scrollHeight-feed.scrollTop-feed.clientHeight<90
 $('#intro').hidden=true
 for(const m of data){
 const mine=m.sender===lang,box=add(feed,'article')
 if(mine)box.className='mine'
 if(m.media){const frame=add(box,'div');media(frame,m.media)}
 else{
 add(box,'div',mine?m.original:m.translation)
 const d=add(box,'details')
 add(d,'summary',mine?t('Ver traducción','Çeviriyi gör'):t('Ver original','Orijinali gör'))
 add(d,'div',mine?m.translation:m.original).lang=mine?(lang==='es'?'tr':'es'):m.sender
 }
 add(box,'time',new Date(m.created_at).toLocaleTimeString(lang,{hour:'2-digit',minute:'2-digit'}))
 last=m.id
 }
 if(bottom||data.at(-1).sender===lang)feed.scrollTop=feed.scrollHeight
 }catch{status.dataset.off='1';status.textContent=t('Reconectando…','Yeniden bağlanıyor…')}finally{loading=false}
}
function lock(v){busy=v;send.disabled=$('#add').disabled=$('#rec').disabled=v}
$('form').onsubmit=async e=>{
 e.preventDefault();const text=draft.value.trim();if(!text||busy||recording)return
 lock(true);status.textContent=t('Traduciendo…','Çevriliyor…')
 try{await edge({action:'send',text});if(draft.value.trim()===text)draft.value='';status.textContent='';await sync()}catch{fail()}finally{lock(false)}
}
draft.onkeydown=e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();$('form').requestSubmit()}}
$('#add').onclick=()=>$('#file').click()
$('#file').onchange=e=>{const f=e.target.files[0];e.target.value='';if(f)upload(f)}
async function upload(f){
 const mime=f.type.split(';')[0],ext={'image/jpeg':'jpg','image/png':'png','image/webp':'webp','image/gif':'gif','video/webm':'webm','video/mp4':'mp4','video/quicktime':'mov','audio/ogg':'ogg','audio/mp4':'m4a','audio/webm':'webm'}[mime]
 if(!ext||!f.size||f.size>26214400){status.textContent=t('Formato no válido o más de 25 MB.','Geçersiz dosya veya 25 MB sınırı aşıldı.');return}
 lock(true);status.textContent=t('Enviando…','Gönderiliyor…')
 try{
 const {path,token:sign}=await edge({action:'upload',ext,audio:mime.startsWith('audio/')})
 const {error}=await db.storage.from('kopru-private').uploadToSignedUrl(path,sign,f,{contentType:mime})
 if(error)throw error
 await edge({action:'attach',path});status.textContent='';await sync()
 }catch{fail()}finally{lock(false)}
}
function mic(){icon($('#rec'),t('Grabar audio','Ses kaydet'),'M9 5a3 3 0 1 1 6 0v7a3 3 0 1 1-6 0zM5 11a7 7 0 0 0 14 0M12 18v4M9 22h6')}
$('#rec').onclick=async()=>{
 if(recording){recording.stop();return}
 let stream
 try{
 stream=await navigator.mediaDevices.getUserMedia({audio:true})
 const chunks=[],r=new MediaRecorder(stream)
 recording=r;$('#rec').classList.add('live');icon($('#rec'),t('Parar y enviar','Durdur ve gönder'),'M6 6H18V18H6Z')
 $('#add').disabled=send.disabled=true
 status.textContent=t('Grabando · Pulsa ■ para enviar','Kaydediliyor · Göndermek için ■ tuşuna bas')
 r.ondataavailable=e=>chunks.push(e.data)
 r.onstop=()=>{stream.getTracks().forEach(x=>x.stop());recording=null;mic();$('#rec').classList.remove('live');lock(false);upload(new Blob(chunks,{type:r.mimeType.split(';')[0]}))}
 r.start()
 }catch{stream?.getTracks().forEach(x=>x.stop());recording=null;lock(false);mic();status.textContent=t('Micrófono no disponible','Mikrofon kullanılamıyor')}
}
start().catch(()=>{hint.textContent='Sin conexión · Bağlantı yok';window.addEventListener('online',()=>location.reload(),{once:true})})
