export const languageNames = {'pt-BR':'Portugués (Brasil)',es:'Español',en:'Inglés',tr:'Turco',ar:'Árabe'};
export const providerNames = {deepl:'DeepL',openai:'OpenAI',gemini:'Gemini',claude:'Claude'};

export function roomEditor(db){
 const dialog=document.createElement('dialog');
 dialog.className='welcome room-settings';
 dialog.setAttribute('aria-labelledby','settingsTitle');
 dialog.innerHTML=`
 <form>
  <div class="settings-top"><span class="logo">✦</span><button type="button" class="ghost" aria-label="Cancelar" id="cancelSettings">✕</button></div>
  <h1 id="settingsTitle"></h1>
  <p>Tu idioma · Español</p>
  <label for="roomLabel">Nombre de la conversación</label>
  <input id="roomLabel" name="label" maxlength="40" required autocomplete="off" placeholder="Nombre del contacto">
  <label for="roomLanguage">Idioma de la otra persona</label>
  <select id="roomLanguage" name="language"></select>
  <label for="roomProvider">API de traducción</label>
  <select id="roomProvider" name="provider"></select>
  <div id="routeHint" role="status"></div>
  <button class="send" type="submit" id="saveSettings"></button>
  <div class="error" id="settingsError" role="alert"></div>
 </form>`;
 document.body.append(dialog);
 const $=s=>dialog.querySelector(s);
 const form=$('form'),language=$('#roomLanguage'),provider=$('#roomProvider'),label=$('#roomLabel');
 for(const [code,name] of Object.entries(languageNames))language.add(new Option(name,code));
 for(const [code,name] of Object.entries(providerNames))provider.add(new Option(name,code));
 provider.add(new Option('Sin traducción',''));
 let available=null,lastProvider='deepl',finish;
 function update(){
  const Spanish=language.value==='es';
  if(provider.value)lastProvider=provider.value;
  provider.disabled=Spanish;
  provider.value=Spanish?'':lastProvider;
  provider.lastElementChild.hidden=!Spanish;
  provider.lastElementChild.disabled=!Spanish;
  for(const opt of provider.options){
   if(opt.value)opt.textContent=providerNames[opt.value]+(available&&!available.includes(opt.value)?' · Sin configurar':'');
  }
  $('#routeHint').textContent=Spanish?'Español ↔ Español · Sin traducción ni consumo de API.':
   available&&!available.includes(provider.value)?'Falta la clave de este proveedor en el servidor. Los mensajes quedarán sin traducir.':
   'Español ↔ '+languageNames[language.value]+' · '+providerNames[provider.value]+(available?'':' · Configuración sin verificar');
 }
 language.onchange=provider.onchange=update;
 $('#cancelSettings').onclick=()=>dialog.close();
 dialog.onclose=()=>{finish?.(null);finish=null};
 form.onsubmit=e=>{
  e.preventDefault();
  const name=label.value.trim();
  if(!name){$('#settingsError').textContent='Escribe un nombre.';label.focus();return}
  if(language.value!=='es'&&!provider.value)return;
  finish({name,language:language.value,provider:provider.value||null});
  finish=null;
  dialog.close();
 };
 return current=>new Promise(resolve=>{
  if(dialog.open){resolve(null);return}
  finish=resolve;
  $('#settingsTitle').textContent=current?'Editar conversación':'Nueva conversación';
  $('#settingsError').textContent='';
  $('#saveSettings').textContent=current?'Guardar cambios':'Crear y generar enlace';
  label.value=current?.guest_name||'';
  language.value=current?.guest_lang||'pt-BR';
  lastProvider=provider.value=current?.translator||'deepl';
  update();dialog.showModal();label.focus();
  if(language.value!=='es'||available===null){
   db.functions.invoke('chat-translate-v2',{body:{operation:'providers'}}).then(({data})=>{
    if(Array.isArray(data?.providers)){available=data.providers;if(dialog.open)update()}
   }).catch(()=>{});
  }
 });
}
