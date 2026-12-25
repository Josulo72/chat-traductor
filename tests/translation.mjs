// Run from the repository root with Node 24+. No external requests.
import {readFileSync} from 'node:fs';
import {stripTypeScriptTypes} from 'node:module';
import {runInNewContext} from 'node:vm';
import assert from 'node:assert/strict';
const dir='supabase/functions/chat-translate-v2/';
const ts=name=>stripTypeScriptTypes(readFileSync(dir+name+'.ts','utf8').replace(/^import .*$/gm,'').replace(/^export /gm,''));
let handler, user, room, message, calls, env, writes, collision, fault;
const owner={owner_id:'owner'};
const db={
 auth:{getUser:async()=>({data:{user}})},
 from(table){
  let update;
  return {select(){return this},eq(){return this},is(){return this},
   update(v){update=v;writes.push(v);return this},
   async maybeSingle(){
    if(update&&collision)return {data:null};
    return {data:{chat_v2_config:owner,chat_v2_rooms:room,chat_v2_messages:message}[table]};
   }};
 }
};
const providers=['deepl','openai','gemini','claude'];
const hosts=['api.deepl.com','api.openai.com','generativelanguage.googleapis.com','api.anthropic.com'];
const keys=['DEEPL_API_KEY','OPENAI_API_KEY','GEMINI_API_KEY','ANTHROPIC_API_KEY'];
const fetch=async(url,opt)=>{
 const index=hosts.indexOf(new URL(url).hostname);
 calls.push({index,body:JSON.parse(opt.body),headers:opt.headers});
 if(fault)return Response.json({}, {status:503});
 return Response.json([
  {translations:[{text:'fixture'}]},
  {choices:[{finish_reason:'stop',message:{content:'fixture'}}]},
  {candidates:[{finishReason:'STOP',content:{parts:[{text:'fixture'}]}}]},
  {stop_reason:'end_turn',content:[{type:'text',text:'fixture'}]}
 ][index]);
};
runInNewContext(ts('providers')+'\n'+ts('index'),{createClient:()=>db,fetch,AbortSignal,Response,
 Deno:{serve:h=>handler=h,env:{get:k=>env?.[k]}}});
function reset(source='es',target='pt-BR',provider='deepl'){
 user={id:source==='es'?'owner':'guest'};
 room={guest_id:'guest',active:true};
 message={sender_id:user.id,source_lang:source,target_lang:target,translator:provider,status:'pending',source_text:'fixture text'};
 calls=[];writes=[];env=Object.fromEntries(keys.map((k,i)=>[k,'fixture-secret-'+i]));collision=fault=false;
}
const invoke=async(payload={},token=true)=>handler(new Request('https://example.invalid/',{
 method:'POST',headers:token?{Authorization:'Bearer fixture'}:{},body:JSON.stringify({message_id:'11111111-1111-4111-8111-111111111111',provider:'evil',target_lang:'evil',...payload})
}));
for(const [i,p] of providers.entries())for(const lang of ['en','tr','ar','pt-BR'])for(const [a,b] of [['es',lang],[lang,'es']]){
 reset(a,b,p);
 const response=await invoke();
 assert.equal(response.status,200);assert.equal(calls.length,1);assert.equal(calls[0].index,i);
 assert.equal(writes.at(-1).translated_text,'fixture');
 assert(!JSON.stringify(calls[0].body).includes('secret'));
 assert(JSON.stringify(calls[0].headers).includes('fixture-secret-'+i));
 if(p==='deepl'){
  assert.equal(calls[0].body.source_lang,a==='pt-BR'?'PT':a.toUpperCase());
  assert.equal(calls[0].body.target_lang,b==='en'?'EN-US':b.toUpperCase());
 }else for(const code of [a,b])assert(JSON.stringify(calls[0].body).includes({es:'Spanish',en:'English',tr:'Turkish',ar:'Arabic','pt-BR':'Brazilian Portuguese'}[code]));
}
console.log('PASS 32 mocked provider directions');
for(const actor of ['guest','owner']){
 reset('es','es',null);env={};user.id=message.sender_id=actor;
 assert.equal((await invoke()).status,200);assert.equal(calls.length,0);assert.equal(writes.length,0);
}
for(const [status,configure] of [[404,()=>user.id='outside'],[403,()=>room.active=false],[409,()=>collision=true],[503,()=>env={}],[200,()=>message.media_kind='audio'],[200,()=>message.status='translated'],[400,()=>message.translator='unknown']]){
 reset();configure();assert.equal((await invoke()).status,status);assert.equal(calls.length,0);
}
reset();assert.equal((await invoke({},false)).status,401);
const caps=await (await invoke({operation:'providers'})).json();assert.deepEqual(caps,{providers});
user.id='guest';assert.equal((await invoke({operation:'providers'})).status,403);assert.equal(calls.length,0);
reset();fault=true;assert.equal((await invoke()).status,502);assert.equal(calls.length,1);assert.equal(writes.at(-1).status,'failed');
reset('pt-BR',null,null);assert.equal((await invoke()).status,200);assert.equal(calls[0].body.target_lang,'ES');
console.log('PASS ES/ES zero calls, legacy room, denial, concurrency, missing keys, no fallback, owner-only provider status');
