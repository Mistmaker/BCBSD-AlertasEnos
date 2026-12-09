import test from "node:test";
import assert from "node:assert/strict";
import {isPressReport,PRESS_BLOCK_FROM} from "../src/road-discovery.js";

const after=new Date(PRESS_BLOCK_FROM+60000),before=new Date(PRESS_BLOCK_FROM-60000);

test("desde la orden del 21/10/2026 no se publican noticias de diarios",()=>{
  assert.equal(isPressReport({source:"https://www.primicias.ec/sociedad/deslizamiento/"},after),true);
  assert.equal(isPressReport({source:"https://news.google.com/rss/articles/x",publisherURL:"https://eldiario.ec"},after),true);
  assert.equal(isPressReport({source:"https://www.lahora.com.ec/santodomingo/x"},after),true);
});

test("comunicados oficiales siguen publicándose",()=>{
  assert.equal(isPressReport({source:"https://gptsachila.gob.ec/comunicado/"},after),false);
  assert.equal(isPressReport({source:"GAD Provincial Santo Domingo de los Tsáchilas — comunicado gráfico"},after),false);
  assert.equal(isPressReport({source:"https://www.primicias.ec.evil.test/"},after),false);
});

test("escenarios anteriores a la orden no cambian",()=>{
  assert.equal(isPressReport({source:"https://www.primicias.ec/sociedad/x/"},before),false);
});

test("el pronóstico tomado de Primicias ya no se publica ni se muestra",async()=>{
  const {checkForecastBulletins,currentBulletin}=await import("../src/forecast-bulletins.js");
  const store=new Map(),env={ALERTS:{put:async(k,v)=>store.set(k,v),get:async()=>null,delete:async k=>store.delete(k)}};
  let published=0;
  const status=await checkForecastBulletins(env,{now:after,fetcher:async()=>{throw Error("no debe consultar")},publish:async()=>{published++;}});
  assert.equal(published,0);
  assert.match(status.disabled,/solo comunicados oficiales/);
  assert.equal(currentBulletin({expiresAt:"2026-12-01T00:00:00Z",publishedAt:"2026-10-21T10:00:00Z",
    source:"https://www.primicias.ec/sociedad/inamhi-x/",summary:"x"},after),null);
});
