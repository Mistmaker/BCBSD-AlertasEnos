import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import {queueTelegram,drainTelegram} from '../src/telegram-channel.js';
const id='7dcce18a-896e-4403-9a25-ac674585eb08';
const url='https://vigilancia-santo-domingo-piloto.rerikloco.workers.dev/comunicados/inamhi-el-nino-20261023.jpeg';
class KV{data=new Map();async get(k,f){const v=this.data.get(k);return v==null?null:f==='json'?JSON.parse(v):v;}async put(k,v){this.data.set(k,v);}async delete(k){this.data.delete(k);}async list({prefix}){return {keys:[...this.data.keys()].filter(k=>k.startsWith(prefix)).map(name=>({name}))};}}
const now=Date.parse('2026-10-23T23:00:00Z');
const alert={id,category:'otro_incidente',title:'Comunicado INAMHI',body:'Comunicado aprobado',source:'INAMHI',location:'Ecuador',observedAt:new Date(now).toISOString(),recommendation:'Canales oficiales'};
const environment=()=>({ALERTS:new KV(),TELEGRAM_ENABLED:'true',TELEGRAM_BOT_TOKEN:'123:abcdefghijklmnopqrstuv',TELEGRAM_CHAT_IDS:'123,-456'});
test('comunicado aprobado entrega foto original a personal y grupo sin repetir',async()=>{
 const env=environment(),calls=[];
 await queueTelegram(env,alert,now);
 const read=async(endpoint,options)=>{calls.push(endpoint);const body=JSON.parse(options.body);assert.ok(endpoint.endsWith('/sendPhoto'));assert.equal(body.photo,url);assert.match(body.caption,/23 oct 2026/);assert.ok(!body.text);return new Response(JSON.stringify({ok:true}));};
 assert.equal((await drainTelegram(env,{now,read})).accepted,2);
 await drainTelegram(env,{now,read});assert.equal(calls.length,2);
});
test('un rechazo de la foto conserva pendiente el adjunto, sin sustituirlo por texto',async()=>{
 const env=environment();env.TELEGRAM_CHAT_IDS='123';await queueTelegram(env,alert,now);let calls=0;
 const result=await drainTelegram(env,{now,read:async(endpoint)=>{calls++;assert.ok(endpoint.endsWith('/sendPhoto'));return new Response(JSON.stringify({ok:false,error_code:400}),{status:400});}});
 assert.equal(result.failed,1);assert.equal(calls,1);assert.ok([...env.ALERTS.data.keys()].some(k=>k.startsWith('telegram:pending:')));
});
test('la aplicación muestra el original ampliable en el aviso existente, sin añadir imágenes a otros avisos',async()=>{
 const source=await readFile(new URL('../public/app.js',import.meta.url),'utf8');
 class Element{children=[];style={};append(...nodes){this.children.push(...nodes);}setAttribute(){}}
 const context={document:{createElement:()=>new Element()}};
 vm.runInNewContext(source.slice(0,source.indexOf('let vapidKey')),context);
 const card=new Element();context.appendApprovedCommunication(card,{id},true);
 const figure=card.children[0],link=figure.children[0],image=link.children[0];
 assert.equal(image.src,'/comunicados/inamhi-el-nino-20261023.jpeg');assert.equal(link.target,'_blank');assert.match(image.alt,/23 de octubre de 2026/);
 const other=new Element();context.appendApprovedCommunication(other,{id:'otro'});assert.equal(other.children.length,0);
});
