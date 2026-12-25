// Local MCP stdio only. The dedicated credential is never a Supabase user session.
import {createInterface} from 'node:readline';
import {readFileSync,writeFileSync,realpathSync,lstatSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {resolve,dirname,join} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const endpoint='https://zcxvvjjxfhynduyysqvl.supabase.co/rest/v1/rpc/chat_v2_manage';
const site='https://josulo72.github.io/chat-traductor/';
const id={type:'string',format:'uuid'};
const settings={name:{type:'string',minLength:1,maxLength:40},language:{enum:['es','en','tr','ar','pt-BR']},
 provider:{enum:['deepl','openai','gemini','claude',null]}};
const spec=[
 ['list','Lista los chats administrables sin mensajes ni datos de autenticación.',{}],
 ['create','Crea un chat y guarda la invitación privada localmente. Usa provider null para español.',settings],
 ['edit','Actualiza nombre, idioma y API sin cambiar el historial. Usa provider null para español.',{id,...settings}],
 ['active','Cierra o reabre el acceso al chat.',{id,active:{type:'boolean'}}],
 ['invite','Regenera el enlace de una sala pendiente e invalida el anterior.',{id}],
 ['revoke','Revoca el enlace de una sala pendiente.',{id}]
];
export const tools=spec.map(([op,description,properties])=>({
 name:'chat_'+op,description,inputSchema:{type:'object',properties,required:Object.keys(properties),additionalProperties:false},
 annotations:{readOnlyHint:op==='list',destructiveHint:!['create','list'].includes(op),openWorldHint:false}
}));
function validate(name,args){
 const tool=tools.find(t=>t.name===name);
 if(!tool||!args||typeof args!=='object'||Array.isArray(args))throw Error();
 const schema=tool.inputSchema;
 if(Object.keys(args).length!==schema.required.length)throw Error();
 for(const [k,s] of Object.entries(schema.properties)){
  const value=args[k];
  if(!Object.hasOwn(args,k)||(s.enum?!s.enum.includes(value):typeof value!==s.type))throw Error();
 }
 if('id' in args&&!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(args.id))throw Error();
 if('name' in args&&(!args.name.trim()||[...args.name].length>40||/[\x00-\x1f]/.test(args.name)||(args.language==='es')!==(args.provider===null)))throw Error();
 return name.slice(5);
}
function directory(){
 const folder=join(root,'privado-brasil');
 if(lstatSync(folder).isSymbolicLink()||realpathSync(folder)!==folder)throw Error();
 return folder;
}
function saveInvite(token){
 const name='Invitacion-'+randomUUID()+'.txt';
 writeFileSync(join(directory(),name),site+'#invite='+token,{flag:'wx',mode:0o600});
 return name;
}
async function rpc(action,args){
 const secret=readFileSync(join(directory(),'mcp-admin.key'),'utf8').trim();
 if(!/^[a-f0-9]{64}$/.test(secret))throw Error();
 const apiKey=readFileSync(join(root,'index.html'),'utf8').match(/^const KEY='([^']+)'/m)?.[1];
 if(!apiKey)throw Error();
 const res=await fetch(endpoint,{method:'POST',redirect:'error',signal:AbortSignal.timeout(15000),
  headers:{apikey:apiKey,'x-chat-admin':secret,'Content-Type':'application/json'},
  body:JSON.stringify({p_action:action,p_args:args})});
 if(!res.ok)throw Error();
 return res.json();
}
export function server(call=rpc,save=saveInvite){
 let initialized=false,ready=false;
 return async msg=>{
  const id=msg?.id;
  const fail=(code,message)=>({jsonrpc:'2.0',id:id??null,error:{code,message}});
  const ok=result=>({jsonrpc:'2.0',id,result});
  if(msg?.jsonrpc!=='2.0'||typeof msg.method!=='string')return fail(-32600,'Invalid request');
  if(id===undefined){
   if(msg.method==='notifications/initialized'&&initialized)ready=true;
   return;
  }
  if(msg.method==='ping')return ok({});
  if(msg.method==='initialize'){
   const v=msg.params?.protocolVersion;
   initialized=true;ready=false;
   return ok({protocolVersion:['2025-11-25','2025-06-18','2025-03-26','2024-11-05'].includes(v)?v:'2025-11-25',
    capabilities:{tools:{}},serverInfo:{name:'chat-admin',version:'1.0.0'}});
  }
  if(!ready)return fail(-32002,'Not initialized');
  if(msg.method==='tools/list')return ok({tools});
  if(msg.method!=='tools/call')return fail(-32601,'Method not found');
  const args=msg.params?.arguments??{};
  let op;
  try{op=validate(msg.params?.name,args)}catch{return fail(-32602,'Operación o argumentos no válidos')}
  try{
   const data=await call(op,args);
   const result=op==='list'?data.map(({id,name,language,provider,active,linked})=>({id,name,language,provider,active,linked})):{id:data.room_id};
   if(op==='create'||op==='invite'){
    if(!/^[a-f0-9]{64}$/.test(data.token))throw Error();
    result.invitationFile=save(data.token);
   }
   return ok({content:[{type:'text',text:JSON.stringify(result)}]});
  }catch{
   return ok({isError:true,content:[{type:'text',text:'No se pudo completar la operación. Comprueba el permiso y el estado del chat antes de repetirla.'}]});
  }
 };
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 const handle=server();
 for await(const line of createInterface({input:process.stdin,crlfDelay:Infinity})){
  try{
   const response=await handle(JSON.parse(line));
   if(response)process.stdout.write(JSON.stringify(response)+'\n');
  }catch{process.stdout.write('{"jsonrpc":"2.0","id":null,"error":{"code":-32700,"message":"Parse error"}}\n')}
 }
}
