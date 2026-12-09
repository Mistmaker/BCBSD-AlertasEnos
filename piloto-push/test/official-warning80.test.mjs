import test from 'node:test';
import assert from 'node:assert/strict';
import {verifiedRecovery,checkOfficialWarnings,analyzeCap} from '../src/official-monitor.js';
import {validateIncident} from '../src/validate-incident.js';
import {composeSituationNews} from '../src/situation-news.js';
import {buildDetailedSituation} from '../src/situation-detailed.js';
class KV{m=new Map();async get(k,type){const v=this.m.get(k);return type==='json'&&v?JSON.parse(v):v??null;}async put(k,v){this.m.set(k,v);}async delete(k){this.m.delete(k);}}
const before=new Date('2026-10-15T16:00:00Z'),during=new Date('2026-10-15T17:00:00Z');
test('80 disponible desde emisión 10:20; vigencia 12:00 al18 23:00; nunca revive 79',()=>{
 assert.equal(verifiedRecovery(new Date('2026-10-15T15:19:59Z')),null);
 const w=verifiedRecovery(new Date('2026-10-15T15:20:00Z'));assert.equal(w.number,80);assert.equal(w.issuedAt,'2026-10-15T10:20:00-05:00');assert.equal(w.startsAt,'2026-10-15T12:00:00-05:00');assert.ok(w.url.endsWith('/boletines/inamhi-advertencia-80-20261015.pdf'));assert.match(w.provenance,/no implica detección automática/);assert.equal(verifiedRecovery(new Date('2026-10-19T04:00:00Z')),null);
});
test('publica documento aportado aunque CAP no lo liste, con fechas y pronóstico explícitos',async()=>{
 const env={ALERTS:new KV()},events=[];const summary=await checkOfficialWarnings(env,{now:before,fetcher:async()=>new Response('<rss><channel></channel></rss>'),publish:async a=>{assert.ok(validateIncident(a,+before));events.push(a);return {ok:true,delivery:{acceptedByPushService:1,failed:0}};}});
 assert.equal(events.length,1);assert.equal(events[0].eventKey,'inamhi-80-2026-10-15');assert.match(events[0].body,/12:00/);assert.match(events[0].body,/23:00/);assert.match(events[0].body,/PRONÓSTICO/);assert.equal(summary.accepted,1);assert.equal((await env.ALERTS.get('official:latest','json')).number,80);
});
test('Situación diferencia emisión anticipada de vigencia y conserva horas de Ecuador en24h',()=>{
 const warning=verifiedRecovery(before),early=buildDetailedSituation({warning,now:before});assert.equal(early.status,'advertencia_emitida');assert.match(early.advertencia,/vigencia próxima/);assert.match(early.advertencia,/10:20/);assert.match(early.advertencia,/12:00/);assert.doesNotMatch(composeSituationNews({warning,now:before}),/OFICIAL VIGENTE/);assert.match(composeSituationNews({warning,now:before}),/VIGENCIA PRÓXIMA/);
 const active=buildDetailedSituation({warning,now:during});assert.equal(active.status,'advertencia_vigente');assert.match(composeSituationNews({warning,now:during}),/OFICIAL VIGENTE/);assert.match(active.tendencia,/tarde del 17/);
});
test('CAP80 y PDF usan una sola identidad de envío, sin repetir el episodio',async()=>{
 const url='https://cap-sources.s3.amazonaws.com/ec-inamhi-es/80.xml',env={ALERTS:new KV()},events=[];
 const xml='<alert><identifier>inamhi80</identifier><sender>INAMHI</sender><sent>2026-10-15T10:20:00-05:00</sent><status>Actual</status><msgType>Alert</msgType><scope>Public</scope><info><language>es-EC</language><category>Met</category><event>Lluvias</event><onset>2026-10-15T12:00:00-05:00</onset><expires>2026-10-18T23:00:00-05:00</expires><headline>Advertencia 80 lluvias</headline><description>Tormentas en Santo Domingo</description><area><areaDesc>Santo Domingo de los Tsáchilas</areaDesc></area></info></alert>';
 assert.equal(analyzeCap(xml,during,url).length,1);
 await checkOfficialWarnings(env,{now:during,fetcher:async u=>new Response(u===url?xml:'<rss><channel><item><link>'+url+'</link></item></channel></rss>'),publish:async a=>{events.push(a.eventKey);return {ok:true,duplicate:true,delivery:{failed:0}};}});assert.equal(events.length,1);assert.equal(events[0],'inamhi-80-2026-10-15');
});
