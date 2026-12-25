// Explicit opt-in only. Synthetic inputs through the production provider adapter.
import {available,route,translate} from '../supabase/functions/chat-translate-v2/providers.ts'
const env=name=>process.env[name]
const provider=process.argv[2]||'deepl'
if(!available(env).includes(provider)){
 console.error('BLOCKED provider not configured')
 process.exitCode=2
}else if(!process.argv.includes('--live')){
 console.error('BLOCKED explicit --live required')
 process.exitCode=2
}else{
 for(const [source,target,input,check] of [
  ['es','pt-BR','La ventana está abierta.',/janela.*aberta/i],
  ['pt-BR','es','O cachorro está dormindo.',/perro.*(durmiendo|duerme|dormido)/i]
 ]){
  const pair=route({source_lang:source,target_lang:target,translator:provider})
  try{
   const output=await translate(input,pair,env)
   if(!check.test(output))throw Error('assertion')
   console.log('PASS',source,target,provider)
  }catch{console.error('FAIL',source,target,'translation or assertion');process.exitCode=1;break}
 }
}
