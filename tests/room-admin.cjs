// Run from the repository root. QA dependencies and browser stay outside Git.
const qaRoot=require('node:path').resolve('node_modules/br-qa')
const qa=require('node:module').createRequire(require('node:path').join(qaRoot,'check.cjs'))
const {PGlite}=qa('@electric-sql/pglite')
const {chromium}=qa('playwright-core')
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const read=f=>fs.readFileSync(f,'utf8')
const db=new PGlite()
const uid=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0')
const owner=uid(1)
async function setup(){
 await db.exec("create role anon; create role authenticated; create schema auth; create table auth.users(id uuid primary key); create table public.profiles(id uuid, lang text); create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$; grant usage on schema auth to authenticated;")
 for(let i=1;i<=12;i++)await db.query('insert into auth.users values ($1)',[uid(i)])
 const base=read('migrations/chat_v2_private_es_pt.sql').replace('create extension if not exists pgcrypto;','').split('do $$')[0]
 await db.exec(base)
 await db.exec(read('migrations/chat_v2_admin_new_chat.sql'))
 await db.query('insert into chat_v2_config(owner_id) values ($1)',[owner])
 await db.query("insert into chat_v2_rooms(guest_id,guest_name) values ($1,'Anterior')",[uid(9)])
 await db.exec(read('migrations/chat_v2_private_invites.sql'))
 await db.exec('alter table chat_v2_messages add column media_kind text,add column media_path text,add column media_mime text')
 await db.exec(read('migrations/chat_v2_languages_admin.sql'))
 console.log('SQL applied')
}
function as(id,sql,args=[]){
 return db.transaction(async tx=>{
  await tx.query("select set_config('request.jwt.claim.sub',$1,true)",[id])
  await tx.exec('set local role authenticated')
  return (await tx.query(sql,args)).rows
 })
}
const scalar=async(id,s,a)=>(await as(id,s,a))[0].v
const issue=(id,r,n,revoke=false)=>scalar(id,'select chat_v2_invite($1,$2,$3) v',[r,n,revoke])
const accept=(id,t)=>scalar(id,'select chat_v2_accept_invite($1) v',[t])
async function security(){
 const g=uid(8)
 for(const op of [()=>issue(g,null,'forbidden'),()=>as(g,'select * from chat_v2_invites'),()=>as(g,"select chat_v2_register('Test')"),()=>as(g,"select chat_v2_create_room('Test')")]){
  await assert.rejects(op,e=>e.code==='42501')
 }
 const a=await issue(owner,null,'Pending')
 assert.equal(await accept(owner,a.token),null)
 assert.equal(await accept(uid(9),a.token),null)
 assert.equal((await as(uid(9),'select * from chat_v2_rooms'))[0].guest_name,'Anterior')
 assert.equal((await as(g,'select * from chat_v2_rooms')).length,0)
 await assert.rejects(issue(g,a.room_id,null,true),e=>e.code==='42501')
 await as(owner,'update chat_v2_rooms set active=false where id=$1',[a.room_id])
 await as(owner,'update chat_v2_rooms set active=true where id=$1',[a.room_id])
 assert.equal(await accept(g,a.token),null)
 const b=await issue(owner,a.room_id,null)
 await db.query("update chat_v2_invites set expires_at=now()-interval '1 day' where room_id=$1",[a.room_id])
 assert.equal(await accept(g,b.token),null)
 console.log('PASS SQL: owner only, no name claim, hidden tokens, existing identities, close/reopen, expiry')
}
async function backend(id,p){
 const {table,op,filter={},rpc,args}=p
 if(op==='insert'){
 const m=p.msg;return (await as(id,'insert into chat_v2_messages(room_id,sender_id,source_lang,source_text) values ($1,$2,$3,$4) returning id,source_lang,target_lang',[m.room_id,m.sender_id,m.source_lang,m.source_text]))[0]
 }
 if(rpc==='chat_v2_manage')return manage(id,args.p_action,args.p_args)
 if(rpc==='chat_v2_invite')return issue(id,args.p_room,args.p_name,args.p_revoke)
 if(rpc==='chat_v2_accept_invite')return accept(id,args.p_token)
 if(rpc==='chat_v2_owner_name')return 'Anfitrión'
 if(rpc)return null
 if(!['chat_v2_rooms','chat_v2_config','chat_v2_messages'].includes(table))return []
 const keys=Object.keys(filter)
 assert(keys.every(k=>['owner_id','id','guest_id','room_id'].includes(k)))
 const where=keys.length?' where '+keys.map((k,i)=>k+'=$'+(i+1)).join(' and '):''
 const rows=await as(id,'select * from '+table+where+(table==='chat_v2_rooms'?' order by created_at desc':''),Object.values(filter))
 return op==='single'?rows[0]||null:rows
}
const shim=String.raw`
export function createClient(api,key,opts){const storage=opts.auth.storageKey||'regular';
 const session=()=>({data:{session:{user:{id:window.testUid}}}})
 const request=async p=>{try{return {data:await window.sql(p)}}catch{return {error:{message:'RPC rejected'}}}}
 return {functions:{invoke:async(n,{body})=>{if(body.operation==='providers')return {data:{providers:['deepl','openai','gemini','claude']}};window.callsToTranslate=(window.callsToTranslate||0)+1;return {}}},auth:{getSession:()=>localStorage.getItem(storage)||window.legacy?session():{data:{session:null}},signInAnonymously:()=>{localStorage.setItem(storage,'yes');return session()},signInWithPassword:async ({email,password})=>{if(email!=='br-'+'a'.repeat(16)+'@example.invalid'||password!=='b'.repeat(36))return {error:{status:400}};localStorage.setItem(storage,'yes');return {data:{user:{id:window.testUid}}}}},
 rpc:(rpc,args)=>request({rpc,args}),removeChannel(){},channel(){return {on(){return this},subscribe(){return this}}},
 from(table){const filter={};return {insert(msg){return {select:()=>({single:()=>request({table,op:'insert',msg})})}},select(){return this},eq(k,v){filter[k]=v;return this},maybeSingle(){return request({table,filter,op:'single'})},order(){return this},limit(){return this},then(resolve,reject){return request({table,filter}).then(resolve,reject)}}}}
}
`

const manage=(who,action,args)=>scalar(who,'select chat_v2_manage($1,$2::jsonb) v',[action,JSON.stringify(args)])
async function verifyAdmin(){
 const secret='1'.repeat(64)
 const rpc=(action,args,auth=secret)=>db.transaction(async tx=>{
  await tx.query("select set_config('request.headers',$1,true)",[JSON.stringify({'x-chat-admin':auth})])
  await tx.exec('set local role anon')
  return (await tx.query('select chat_v2_manage($1,$2::jsonb) v',[action,JSON.stringify(args)])).rows[0].v
 })
 await db.query("insert into chat_v2_mcp_grant(owner_id,credential_hash,expires_at) values ($1,sha256(convert_to($2,'UTF8')),now()+interval '1 hour')",[owner,secret])
 const first=await manage(owner,'list',{})
 assert(first.every(r=>r.language==='pt-BR'&&r.provider==='deepl'))
 assert.deepEqual(await rpc('list',{}),first)
 await assert.rejects(rpc('list',{},''),e=>e.code==='42501')
 await assert.rejects(manage(uid(9),'list',{}),e=>e.code==='42501')
 await assert.rejects(as(uid(9),"update chat_v2_rooms set translator='gemini'"),e=>e.code==='42501')
 await assert.rejects(as(owner,"select * from chat_v2_mcp_grant"),e=>e.code==='42501')
 await assert.rejects(manage(owner,'create',{name:'bad',language:'bg',provider:'deepl'}))
 await assert.rejects(manage(owner,'create',{name:'bad',language:'es',provider:'deepl'}))
 await assert.rejects(manage(owner,'create',{name:'bad',language:'en',provider:'other'}))
 const {server}=await import(require('node:url').pathToFileURL(path.resolve('mcp/chat-admin.mjs')).href)
 let saved
 const handle=server(rpc,t=>{saved=t;return 'fixture.txt'})
 const send=(method,params={},id=1)=>handle({id,jsonrpc:'2.0',method,params})
 const call=(op,args)=>send('tools/call',{name:'chat_'+op,arguments:args})
 await send('initialize',{protocolVersion:'2025-11-25'})
 await handle({jsonrpc:'2.0',method:'notifications/initialized'})
 assert.equal((await send('tools/list')).result.tools.length,6)
 assert.equal((await call('messages',{})).error.code,-32602)
 assert.equal((await call('list',{sql:'bad'})).error.code,-32602)
 const result=async(op,args)=>{const res=await call(op,args);assert(!res.result?.isError);return JSON.parse(res.result.content[0].text)}
 const created=await result('create',{name:'MCP',language:'ar',provider:'openai'})
 const id=created.id
 assert(saved&&id&&!JSON.stringify(created).includes(saved))
 const old=saved
 await result('invite',{id});assert.notEqual(saved,old)
 await result('revoke',{id});assert.equal(await accept(uid(7),saved),null)
 await result('invite',{id});assert.equal(await accept(uid(7),saved),id)
 assert((await call('invite',{id})).result.isError)
 const insert=(who,lang)=>scalar(who,"insert into chat_v2_messages(room_id,sender_id,source_lang,source_text,target_lang,translator) values ($1,$2,$3,'fixture','tr','fake') returning jsonb_build_array(source_lang,target_lang,translator,status) v",[id,who,lang])
 assert.deepEqual(await insert(uid(7),'ar'),['ar','es','openai','pending'])
 await assert.rejects(insert(uid(7),'es'),e=>e.code==='42501')
 for(const [language,provider] of [['tr','claude'],['en','gemini'],['pt-BR','deepl'],['es',null]]){
  await result('edit',{id,name:'MCP',language,provider})
  assert.deepEqual(await insert(owner,'es'),['es',language,provider,provider?'pending':'translated'])
  assert.deepEqual(await insert(uid(7),language),[language,'es',provider,provider?'pending':'translated'])
 }
 assert.equal(await scalar(owner,"select count(*)::int v from chat_v2_messages where room_id=$1 and translator='openai'",[id]),1)
 assert.deepEqual(await result('list',{}),await manage(owner,'list',{}))
 await result('active',{id,active:false})
 assert.equal((await as(uid(7),'select id from chat_v2_rooms')).length,0)
 await assert.rejects(insert(uid(7),'es'))
 await result('active',{id,active:true})
 assert.equal((await as(uid(7),'select id from chat_v2_rooms')).length,1)
 await db.exec("update chat_v2_mcp_grant set expires_at=now()-interval '1 second'")
 await assert.rejects(rpc('list',{}),e=>e.code==='42501')
 console.log('PASS MCP six tools, scoped credential and expiry, RLS, all pairs, no name claim, immutable history')
}
let browser,stage='setup'
async function ui(){
 stage='browser'
 const executablePath=process.env.CHAT_QA_BROWSER||path.join(qaRoot,'standalone/chrome-win/headless_shell.exe')
 browser=await chromium.launch({executablePath,headless:true,args:['--disable-background-networking','--disable-sync','--disable-breakpad','--disable-crash-reporter','--no-first-run','--disable-component-update','--disable-extensions','--disable-gpu']})
 const base='http://127.0.0.1:48973/'
 const html=read('index.html').replace(/^const (API|KEY)\s*=.*$/gm,"const $1='fixture';")
 const errors=[]
 async function page(n,link=base,mobile=false){
  const c=await browser.newContext({viewport:mobile?{width:390,height:844}:{width:1280,height:840},serviceWorkers:'block'})
  await c.route('**/*',r=>{
   const url=new URL(r.request().url()),js=body=>r.fulfill({contentType:'text/javascript',headers:{'access-control-allow-origin':'*'},body})
   if(url.hostname==='cdn.jsdelivr.net'&&url.pathname.includes('supabase-js'))return js(shim)
   if(url.origin+'/'!==base)return r.abort()
   if(url.pathname==='/')return r.fulfill({contentType:'text/html; charset=utf-8',body:html})
   if(['/calls.js','/extra.js','/languages.js','/room-editor.js'].includes(url.pathname))return js(read(url.pathname.slice(1)))
   return r.fulfill({status:204})
  })
  const p=await c.newPage()
  p.setDefaultTimeout(4500)
  p.on('pageerror',e=>{errors.push(e.name);console.log('pageerror',e.name,e.message.replace(/[^a-zA-Z .()]/g,'').slice(0,65))})
  await p.exposeFunction('sql',payload=>backend(uid(n),payload))
  await p.addInitScript(id=>{window.testUid=id;window.legacy=id.endsWith('009');Object.defineProperty(navigator,'clipboard',{value:{writeText:async t=>window.copied=t}})},uid(n))
  await p.goto(link)
  return p
 }
 stage='owner'
 const loginKey='a'.repeat(16)+'.'+'b'.repeat(36)
 async function ownerLogin(mobile){
 const p=await page(1,base+'?admin',mobile)
 await p.waitForSelector('#adminSecret')
 assert(!/yasmin/i.test(await p.innerText('body')))
 await p.fill('#adminSecret',loginKey.slice(0,-1)+'d');await p.click('#adminLogin button')
 await p.waitForFunction(()=>document.querySelector('#error')?.textContent.length>0)
 assert.equal(await p.locator('#rooms').count(),0)
 await p.fill('#adminSecret',loginKey);await p.click('#adminLogin button');await p.waitForSelector('#draft')
 await p.goto(base);await p.waitForSelector('#draft');await p.reload();await p.waitForSelector('#draft')
 assert.equal(await p.locator('.room-item.selected').count(),1)
 const selected=await p.innerText('#headTitle')
 const expected=await as(owner,'select count(*)::int as total from chat_v2_messages where room_id=(select id from chat_v2_rooms where active and guest_id is not null order by created_at desc limit 1)')
 assert.equal(await p.locator('#messages .bubble').count(),expected[0].total)
 assert(selected.length>0)
 assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
 return p
 }
 const a=await ownerLogin(false),mobileOwner=await ownerLogin(true)
 const legacy=await page(9)
 await legacy.waitForSelector('#headTitle')
 assert((await legacy.innerText('#headTitle')).includes('Anterior'))
 const denied=await page(11,base+'?admin')
 await denied.fill('#adminSecret',loginKey);await denied.click('#adminLogin button')
 await denied.waitForFunction(()=>document.querySelector('#error')?.textContent.length>0)
 assert.equal(await denied.locator('#rooms').count(),0)
 console.log('PASS auth mock + SQL: desktop/mobile login and refresh, bad key, wrong identity, recognized owner at root, existing guest')
 async function create(n){
  await a.click('#addChat');await a.fill('#roomLabel',n);await a.click('#saveSettings')
  await a.waitForFunction(n=>document.querySelector('#headTitle')?.textContent.includes(n),n)
  return copy()
 }
 async function copy(){
  await a.click('#copyInvite')
  const good=await a.evaluate(()=>window.copied===document.querySelector('#inviteLink').value && document.querySelector('#inviteResult').textContent==='Enlace copiado')
  assert(good)
  const l=await a.evaluate(()=>window.copied)
  assert(l.startsWith(base+'#invite=')&&l.length===base.length+72)
  return l
 }
 const l1=await create('Brasil A'), l2=await create('Brasil B')
 assert(l1!==l2)
 await mobileOwner.reload();await mobileOwner.waitForSelector('#draft');await mobileOwner.click('#back');await mobileOwner.waitForSelector('.room-item');assert.equal(await mobileOwner.locator('.room-item').filter({hasText:/Brasil [AB]/}).count(),2);assert.equal(await mobileOwner.locator('.room-item.selected').count(),1);await a.setViewportSize({width:390,height:844})
 assert(await a.locator('#copyInvite').isVisible())
 assert(await a.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
 console.log('PASS UI: 2 rooms, copy clipboard adapter, mobile layout')
 const rooms=await as(owner,'select * from chat_v2_rooms')
 const ids=['Brasil A','Brasil B'].map(n=>rooms.find(r=>r.guest_name===n).id)
 for(let i=0;i<2;i++)await as(owner,"insert into chat_v2_messages(room_id,sender_id,source_lang,source_text) values ($1,$2,'es',$3)",[ids[i],owner,'fixture'+i])
 stage='guest A'
 const g=await page(2,l1,true)
 await g.waitForSelector('#messages .bubble')
 assert(!g.url().includes('#'))
 assert((await g.innerText('#headTitle')).includes('Brasil A'))
 assert(!(await g.innerText('#messages')).includes('fixture1'))
 assert.equal(await g.locator('#invitation,#addChatHeader').count(),0)
 assert.equal((await as(uid(2),'select * from chat_v2_rooms')).length,1)
 assert.equal((await as(uid(2),'select * from chat_v2_messages where room_id=$1',[ids[1]])).length,0)
 await assert.rejects(as(uid(2),"insert into chat_v2_messages(room_id,sender_id,source_lang,source_text) values ($1,$2,'pt-BR','test')",[ids[1],uid(2)]),e=>e.code==='42501')
 assert.equal((await as(uid(2),'update chat_v2_rooms set active=false returning id')).length,0)
 await g.reload();await g.waitForSelector('#messages .bubble')
 console.log('PASS direct guest A, reload, fragment cleared, RLS read/write isolation')
 stage='links'
 const reuse=await page(3,l1);await reuse.waitForSelector('#entryNote')
 const blank=await page(4);await blank.waitForSelector('#entryNote')
 assert.equal(await blank.locator('#messages,#name').count(),0)
 assert.equal(await accept(uid(2),l2.split('=')[1]),null)
 a.on('dialog',d=>d.accept())
 await a.click('#renewInvite');await a.waitForFunction(()=>document.querySelector('#inviteResult').textContent==='Nuevo enlace listo')
 const fresh=await copy()
 assert.equal(await accept(uid(3),l2.split('=')[1]),null)
 await a.click('#revokeInvite');await a.waitForFunction(()=>document.querySelector('#inviteResult').textContent==='Enlace revocado')
 assert.equal(await accept(uid(3),fresh.split('=')[1]),null)
 await a.click('#renewInvite');await a.waitForFunction(()=>document.querySelector('#inviteResult').textContent==='Nuevo enlace listo')
 const b=await page(5,await copy());await b.waitForSelector('#messages .bubble')
 assert((await b.innerText('#headTitle')).includes('Brasil B'))
 assert(!(await b.innerText('#messages')).includes('fixture0'))
 stage='settings'
 await a.click('#editRoom')
 await a.fill('#roomLabel','Dos')
 await a.selectOption('#roomLanguage','es')
 assert(await a.isDisabled('#roomProvider'))
 await a.click('#saveSettings')
 await a.waitForFunction(()=>document.querySelector('#headSubtitle').textContent.includes('Sin traducción'))
 await b.reload();await b.waitForSelector('#draft')
 assert.equal(await b.getAttribute('html','lang'),'es')
 for(const p of [a,b]){
  await p.fill('#draft','mensaje sin traducción');await p.click('#send')
  await p.waitForFunction(()=>[...document.querySelectorAll('.mine')].some(m=>m.textContent.includes('mensaje sin traducción')))
  assert.equal(await p.evaluate(()=>window.callsToTranslate||0),0)
 }
 for(const [language,provider] of [['ar','claude'],['tr','gemini'],['en','openai'],['pt-BR','deepl']]){
  await a.click('#editRoom')
  await a.selectOption('#roomLanguage',language)
  await a.selectOption('#roomProvider',provider)
  await a.click('#saveSettings')
  await a.waitForFunction(p=>document.querySelector('#headSubtitle').textContent.toLowerCase().includes(p),provider)
  await b.reload();await b.waitForSelector('#draft')
  assert.equal(await b.getAttribute('html','lang'),language)
  assert.equal(await b.getAttribute('html','dir'),language==='ar'?'rtl':'ltr')
  assert.equal(await b.locator('.bubble').count(),3)
 }
 await a.click('#close');await a.waitForFunction(()=>document.querySelector('#close').textContent==='Reabrir acceso')
 await b.reload();await b.waitForSelector('#entryNote')
 assert.equal(await b.locator('#messages').count(),0)
 console.log('PASS mobile editor, ES/ES both sessions no translation function, all languages, RTL, preserved history, deactivation')
 assert.equal(errors.length,0)
 console.log('PASS replay, public route, rotation, revocation, guest B only, no JS errors')
}
;(async()=>{await setup();stage='rls';await security();stage='admin';await verifyAdmin();await ui()})().catch(e=>{console.log(e.stack.split('\n').filter(l=>l.includes('room-admin.cjs')).slice(-3));console.log('FAIL',stage,e.name,e.code||'',e.message.split('\n').filter(l=>!l.includes('--')).slice(0,5).join(' ').replace(/[a-zA-Z0-9_-]{24,}/g,'...').slice(0,140));process.exitCode=1}).finally(async()=>{await browser?.close();await db.close()})
