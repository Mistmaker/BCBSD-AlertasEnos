import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";

const wrangler=JSON.parse(await readFile(new URL("../wrangler.jsonc",import.meta.url),"utf8"));
const worker=await readFile(new URL("../src/worker.js",import.meta.url),"utf8");
const manifest=await readFile(new URL("../package.json",import.meta.url),"utf8");

test("Workers Logs activos con registro de todos los Cron del Worker",()=>{
  assert.equal(wrangler.observability.enabled,true);
  assert.equal(wrangler.observability.logs.enabled,true);
  assert.equal(wrangler.observability.logs.head_sampling_rate,1);
  assert.deepEqual(wrangler.triggers.crons,["* * * * *"]);
});

test("el Cron registra sensores, canales oficiales y alertas Push sin registrar contraseñas ni suscripciones",()=>{
  const scheduled=worker.slice(worker.lastIndexOf("async scheduled(controller,env,ctx)"));
  assert.match(scheduled,/console\.info\("BCBSD_CRON"/);
  for(const term of ["sensores_bcb_sd","advertencias_inamhi_cap",
      "novedades_viales","rainLastHourMm","sat2","sat3",
      "acceptedPush","errors","scheduledCron"])
    assert.ok(scheduled.includes(term),"Sin diagnóstico de "+term);
  for(const forbidden of ["env.VAPID_PRIVATE_KEY","env.ADMIN_TOKEN","env.ENROLL_CODE",
      "subscription.endpoint","env.FCM_SERVER_KEY"])
    assert.ok(!scheduled.includes(forbidden),"No registrar secretos: "+forbidden);
  assert.match(scheduled,/Promise\.allSettled/);
});

test("Web Push utiliza VAPID, no depende de un FCM_SERVER_KEY legado",()=>{
  assert.match(worker,/env\.VAPID_PUBLIC_KEY/);
  assert.match(worker,/env\.VAPID_PRIVATE_KEY/);
  assert.match(worker,/buildPushPayload/);
  assert.doesNotMatch(worker,/env\.FCM_SERVER_KEY/);
  assert.match(manifest,/@block65\/webcrypto-web-push/);
});
