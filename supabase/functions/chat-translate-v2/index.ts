import { createClient } from 'jsr:@supabase/supabase-js@2.57.0';
import {available,route,translate} from './providers.ts';
const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{
 'Content-Type':'application/json','Cache-Control':'no-store','Access-Control-Allow-Origin':'*',
 'Access-Control-Allow-Headers':'authorization,apikey,x-client-info,content-type','Access-Control-Allow-Methods':'POST, OPTIONS'}});
const env=(key:string)=>Deno.env.get(key);
const db=createClient(env('SUPABASE_URL')!,env('SUPABASE_SERVICE_ROLE_KEY')!,{auth:{persistSession:false,autoRefreshToken:false}});
Deno.serve(async request=>{
 if(request.method==='OPTIONS')return json({},200);
 if(request.method!=='POST')return json({error:'method_not_allowed'},405);
 const token=(request.headers.get('Authorization')??'').replace(/^Bearer\s+/i,'').trim();
 if(!token)return json({error:'missing_token'},401);
 const {data:{user},error:authError}=await db.auth.getUser(token);
 if(authError||!user)return json({error:'unauthorized'},401);
 const payload=await request.json().catch(()=>null);
 if(payload?.operation==='providers'){
  const {data:config}=await db.from('chat_v2_config').select('owner_id').eq('singleton',true).maybeSingle();
  if(config?.owner_id!==user.id)return json({error:'forbidden'},403);
  return json({providers:available(env)});
 }
 const id=payload?.message_id;
 if(typeof id!=='string'||!/^[0-9a-f-]{36}$/i.test(id))return json({error:'invalid_message_id'},400);
 const table=()=>db.from('chat_v2_messages');
 const {data:m,error}=await table().select('id,room_id,sender_id,source_lang,target_lang,translator,source_text,status,media_kind').eq('id',id).eq('sender_id',user.id).maybeSingle();
 if(error)return json({error:'database_error'},500);
 if(!m||m.sender_id!==user.id)return json({error:'not_found'},404);
 const {data:r}=await db.from('chat_v2_rooms').select('guest_id,active').eq('id',m.room_id).maybeSingle();
 if(!r?.active)return json({error:'room_unavailable'},403);
 if(r.guest_id!==user.id){
  const {data:c}=await db.from('chat_v2_config').select('owner_id').eq('singleton',true).maybeSingle();
  if(!c||user.id!==c.owner_id)return json({error:'forbidden'},403);
 }
 if(m.media_kind)return json({status:'skipped'});
 let pair;
 try{pair=route(m)}catch{return json({error:'invalid_route'},400)}
 if(!pair)return json({status:'skipped'});
 if(m.status==='translated')return json({status:'translated'});
 // Claim once even if two clients race. Never forward a message to another provider on failure.
 const {data:claimed,error:claimError}=await table().update({translation_started_at:new Date().toISOString()})
   .eq('id',id).eq('status','pending').is('translation_started_at',null).select('id').maybeSingle();
 if(claimError)return json({error:'database_error'},500);
 if(!claimed)return json({status:m.status},409);
 try{
  const translated=await translate(m.source_text,pair,env);
  const {error:write}=await table().update({translated_text:translated,status:'translated'}).eq('id',id);
  if(write)throw Error('database_write_error');
  return json({status:'translated'});
 }catch(e){
  await table().update({status:'failed'}).eq('id',id);
  if(e instanceof Error&&e.message==='not_configured')return json({error:'translation_not_configured'},503);
  return json({error:'translation_failed'},502);
 }
});
