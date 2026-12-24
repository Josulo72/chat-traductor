import {createClient} from 'jsr:@supabase/supabase-js@2.57.0'
const db=createClient(Deno.env.get('SUPABASE_URL')!,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
const bucket=db.storage.from('kopru-private')
const headers={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'authorization,apikey,content-type,x-client-info,x-kopru','Cache-Control':'no-store'}
const reply=(body:unknown,status=200)=>Response.json(body,{status,headers})
Deno.serve(async req=>{
 if(req.method==='OPTIONS')return reply({})
 if(req.method!=='POST')return reply({},405)
 try{
 const token=req.headers.get('x-kopru')||''
 if(!/^[\da-f]{64}$/.test(token))return reply({},403)
 const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token))),b=>b.toString(16).padStart(2,'0')).join('')
 const {data:person}=await db.from('kopru_keys').select('lang').eq('digest',digest).maybeSingle()
 if(!person)return reply({},403)
 const sender=person.lang
 const {action,text,path,ext,audio}=await req.json()
 if(action==='upload'&&typeof ext==='string'&&/^(jpg|png|webp|gif|mp4|webm|mov|m4a|ogg|mp3)$/.test(ext)){
 const key=sender+'/'+(audio?'audio-':'')+crypto.randomUUID()+'.'+ext
 const {data,error}=await bucket.createSignedUploadUrl(key)
 return error?reply({},502):reply({path:key,token:data.token})
 }
 if(action==='read'||action==='attach'){
 if(typeof path!=='string'||!/^(es|tr)\/(?:audio-)?[a-f0-9-]{36}\.\w+$/.test(path))return reply({},400)
 if(action==='read'){
 const {data,error}=await bucket.createSignedUrl(path,7200)
 return error?reply({},404):reply({url:data.signedUrl})
 }
 if(!path.startsWith(sender+'/'))return reply({},403)
 const {data,error}=await bucket.createSignedUrl(path,60)
 if(error||!data)return reply({},404)
 const {error:e}=await db.from('kopru_messages').insert({sender,media:path})
 return reply({},e?500:200)
 }
 if(!['send','preview'].includes(action)||typeof text!=='string'||!text.trim()||text.length>5000)return reply({},400)
 const key=Deno.env.get('DEEPL_API_KEY')
 if(!key)return reply({error:'key'},503)
 const base=Deno.env.get('DEEPL_API_URL')||(key.endsWith(':fx')?'https://api-free.deepl.com':'https://api.deepl.com')
 const result=await fetch(base+'/v2/translate',{method:'POST',headers:{Authorization:'DeepL-Auth-Key '+key,'Content-Type':'application/json'},body:JSON.stringify({text:[text],source_lang:sender==='es'?'ES':'AR',target_lang:sender==='es'?'AR':'ES'})})
 if(!result.ok)return reply({error:'deepl',status:result.status},502)
 const translation=(await result.json()).translations?.[0]?.text
 if(!translation)return reply({},502)
 if(action==='send'){
 const {error}=await db.from('kopru_messages').insert({sender,original:text,translation})
 if(error)return reply({},500)
 }
 return reply({translation})
 }catch{return reply({},500)}
})
