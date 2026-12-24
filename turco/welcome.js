import sealed from './story-data.js'
const $=s=>document.querySelector(s)
const storage={
 get(k){try{return localStorage.getItem('kopru.'+k)}catch{return null}},
 set(k,v){try{localStorage.setItem('kopru.'+k,v);return true}catch{return false}},
 clear(){try{localStorage.removeItem('kopru.access')}catch{}}
}
const standalone=()=>matchMedia('(display-mode: standalone)').matches||navigator.standalone
let promptInstall
window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();promptInstall=e})
window.addEventListener('appinstalled',()=>{promptInstall=null;document.querySelectorAll('.install').forEach(b=>b.hidden=true)})
if('serviceWorker' in navigator)navigator.serviceWorker.register('./sw.js').catch(console.warn)
export function access(){return location.hash.slice(1)||storage.get('access')||''}
export function requestLink(invalid=false){
 const ar=navigator.language.startsWith('ar')
 document.documentElement.dir=ar?'rtl':'ltr'
 document.documentElement.lang=ar?'ar':'es'
 $('#ask').textContent=(invalid?(ar?'رابط غير صالح. ':'Enlace no válido. '):'')+(ar?'الصقي رابطك الخاص هنا.':'Pega aquí tu enlace privado.')+' · '+(ar?'Enlace privado':'رابط خاص')
 const input=$('#unlock input')
 $('#openLink').textContent='Entrar · دخول'
 $('#openLink').onclick=()=>{
 const k=input.value.trim().match(/#([a-f0-9]{64})$/)?.[1]
 if(!k){$('#ask').textContent='Enlace no válido · رابط غير صالح';return}
 location.replace(location.pathname+'#'+k);location.reload()
 }
 $('#unlock').showModal()
}
async function decode(token,lang){
 const bytes=Uint8Array.from(atob(sealed[lang==='es'?0:1]),x=>x.charCodeAt(0))
 const key=await crypto.subtle.importKey('raw',Uint8Array.from(token.match(/../g),x=>parseInt(x,16)),'AES-GCM',false,['decrypt'])
 return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes.slice(0,12)},key,bytes.slice(12))))
}
export async function showStory(token,lang,t){
 const [,b,from,,first,last]=await decode(token,lang)
 const a='Yasmine',to=a
 const story=$('#story'),settings=$('#settings'),trail=$('#trail'),land=$('#land')
 const castle=$('#castle'),port=$('#port')
 castle.src=first
 port.src=last
 const contact=t(a,b)
 $('#view').src=t(last,first)
 $('#seal').textContent=contact[0]
 $('#brand h1').textContent=contact
 $('#sub').textContent=t('Español → Árabe','العربية ← الإسبانية')
 const length=trail.getTotalLength(),seen='photos2.'+lang
 const label=$('#captionLabel'),names=$('#names'),words=$('#words')
 let frame
 function end(){
 cancelAnimationFrame(frame);story.close();storage.set(seen,'1')
 }
 function play(){
 settings.close();story.showModal()
 const reduced=matchMedia('(prefers-reduced-motion:reduce)').matches
 let start=performance.now()
 let stage=-1
 function draw(now){
 const s=reduced?15:(now-start)/1000
 const p=Math.min(1,Math.max(0,(s-3.2)/6))
 const progress=p*p*(3-2*p)
 const point=trail.getPointAtLength(progress*length)
 port.style.opacity=progress
 land.querySelector('svg').style.opacity=Math.sin(Math.PI*progress)
 
 trail.style.strokeDashoffset=1-Math.min(1,progress*1.04)
 $('#spark').setAttribute('cx',point.x);$('#spark').setAttribute('cy',point.y)
 const next=s<3.9?0:s<7.9?1:s<11?2:3
 if(next!==stage){
 stage=next;story.dataset.scene=stage
 label.textContent=[t('España','إسبانيا'),'✦',t('Árabe','العربية'),t('Español · Árabe','العربية · الإسبانية')][stage]
 names.textContent=[from,'Köprü',to,a+' & '+b][stage]
 words.textContent=[t('Desde el castillo de los Templarios…','من قلعة فرسان الهيكل…'),t('Un hilo de luz sobre el Mediterráneo','خيط من نور فوق البحر المتوسط'),t('…hasta ti, Yasmine.','…إليكِ يا ياسمين.'),t('Dos idiomas, un solo puente.','لغتان وجسر واحد.')][stage]
 if(!reduced)$('.caption').animate([{opacity:0,transform:'translateY(12px)'},{opacity:1,transform:'translateY(0)'}],{duration:850,easing:'ease-out'})
 $('.bottom').hidden=stage!==3
 $('#skip').hidden=stage===3
 }
 if(s<12)frame=requestAnimationFrame(draw)
 }
 Promise.race([Promise.allSettled([castle.decode(),port.decode()]),new Promise(resolve=>setTimeout(resolve,3000))]).then(()=>{if(story.open)draw(start=performance.now())})
 }
 $('#skip').textContent=t('Saltar','تخطي')+' →'
 $('#enter').textContent=t('Entrar en Köprü','دخول Köprü')+'  →'
 $('#enter').onclick=$('#skip').onclick=end
 story.oncancel=end
 $('#options').hidden=false
 $('#options').setAttribute('aria-label',t('Opciones','الخيارات'))
 $('#options').onclick=()=>{settings.showModal();$('#how').textContent=''}
 $('.dismiss').onclick=()=>settings.close()
 $('#again').textContent=t('Volver a ver la presentación','إعادة عرض المقدمة')
 $('#again').onclick=play
 $('#forget').textContent=t('Olvidar acceso en este dispositivo','نسيان بيانات الدخول على هذا الجهاز')
 $('#forget').onclick=()=>{storage.clear();location.replace(location.pathname);location.reload()}
 function remember(){
 if(storage.get('access')===token)return true
 if(!confirm(t('¿Guardar el acceso en este dispositivo? Quien lo use podrá abrir el chat.','هل تريدين حفظ الدخول على هذا الجهاز؟ سيتمكن أي شخص يستخدمه من فتح المحادثة.')))return false
 const saved=storage.set('access',token)
 if(!saved)alert(t('No se pudo guardar el acceso. Conserva tu enlace.','Erişim kaydedilemedi. الرابطnı sakla.'))
 return saved
 }
 document.querySelectorAll('.install').forEach(btn=>{
 btn.hidden=!!standalone()
 btn.textContent=t('Instalar Köprü','تثبيت Köprü')
 btn.onclick=async()=>{
 if(!remember())return
 if(promptInstall){const prompt=promptInstall;promptInstall=null;await prompt.prompt();return}
 end();settings.showModal()
 const ios=/iPad|iPhone|iPod/.test(navigator.userAgent)||navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1
 $('#how').textContent=(ios?t('En Safari, pulsa Compartir y luego Añadir a pantalla de inicio.','في سفاري، اضغطي على مشاركة ثم إضافة إلى الشاشة الرئيسية.'):t('En el menú del navegador, busca «Instalar aplicación» o «Añadir a pantalla de inicio».','اختاري تثبيت التطبيق أو الإضافة إلى الشاشة الرئيسية من قائمة المتصفح.'))+' '+t('Si te pide acceso al abrirla, pega tu enlace privado.','الصقي رابطك الخاص إذا طُلب منك ذلك عند فتح التطبيق.')
 }
 })
 if(standalone()&&location.hash)remember()
 if(!storage.get(seen))play()
}
