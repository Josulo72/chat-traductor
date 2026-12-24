import webpush from 'npm:web-push@3.6.7'

async function vapid(){
 const table=db.from('kopru_vapid')
 const {data,error}=await table.select('keys').maybeSingle()
 if(error)throw error
 if(data)return data.keys
 await table.insert({keys:webpush.generateVAPIDKeys()})
 const result=await table.select('keys').single()
 if(!result.data)throw Error('vapid')
 return result.data.keys
}
function validEndpoint(endpoint:string){
 try{
  const u=new URL(endpoint)
  return endpoint.length<2048 && u.protocol==='https:' && !u.username && !u.password && !u.port &&
   (['fcm.googleapis.com','updates.push.services.mozilla.com','web.push.apple.com'].includes(u.hostname) ||
    u.hostname.endsWith('.push.apple.com') || u.hostname.endsWith('.notify.windows.com'))
 }catch{return false}
}
async function notifyOther(sender:string){
 const {data}=await db.from('kopru_devices').select('*').neq('lang',sender)
 if(!data?.length)return
 const keys=await vapid()
 await Promise.allSettled(data.map(async device=>{
  if(!validEndpoint(device.endpoint))return
  const request=webpush.generateRequestDetails(device.subscription,JSON.stringify({lang:device.lang==='es'?'es':'ar'}),{
   TTL:3600,urgency:'high',vapidDetails:{subject:'https://josulo72.github.io/chat-traductor/',...keys}
  })
  const response=await fetch(device.endpoint,{method:'POST',headers:request.headers,body:request.body,redirect:'error',signal:AbortSignal.timeout(8000)})
  await response.body?.cancel()
  if([404,410].includes(response.status))await db.from('kopru_devices').delete().eq('endpoint',device.endpoint)
  else if(!response.ok)console.warn('push status',response.status)
 }))
}
function notify(sender:string){
 EdgeRuntime.waitUntil(notifyOther(sender).catch(()=>console.warn('push unavailable')))
}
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
 const {action,text,path,ext,audio,subscription}=await req.json()
 if(action==='push-key')return reply({publicKey:(await vapid()).publicKey})
 if(action==='subscribe'||action==='unsubscribe'){
  const endpoint=subscription?.endpoint
  if(typeof endpoint!=='string'||!validEndpoint(endpoint))return reply({},400)
  const table=db.from('kopru_devices')
  if(action==='unsubscribe'){
   const {error}=await table.delete().eq('endpoint',endpoint).eq('lang',sender)
   return reply({},error?500:200)
  }
  const keys=subscription.keys
  if(!/^[A-Za-z0-9_-]{87}$/.test(keys?.p256dh)||!/^[A-Za-z0-9_-]{22}$/.test(keys?.auth))return reply({},400)
  const {error}=await table.upsert({endpoint,lang:sender,subscription:{endpoint,keys:{auth:keys.auth,p256dh:keys.p256dh}}})
  return reply({},error?500:200)
 }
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
 if(!e)notify(sender)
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
 notify(sender)
 }
 return reply({translation})
 }catch{return reply({},500)}
})