import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = relative => readFile(new URL(relative, import.meta.url), "utf8");
const [workflow,worker,app,guide,wrangler] = await Promise.all([
  read("../../.github/workflows/desplegar-cloudflare.yml"),
  read("../src/worker.js"),
  read("../public/app.js"),
  read("../README.md"),
  read("../wrangler.jsonc")
]);

test("despliegue automático GitHub a main mediante Wrangler sin pasos manuales",()=>{
  assert.match(workflow,/push:\s*\n\s*branches:\s*\[main\]/);
  assert.match(workflow,/npx wrangler deploy/);
  assert.match(workflow,/node --test test\/\*\.test\.mjs/);
  assert.match(workflow,/Comprobar advertencias INAMHI después del despliegue/);
  assert.doesNotMatch(workflow,/^\s*GH_DISPATCH_TOKEN:\s*\$\{\{/m,
    'el despliegue no debe cargar un secreto de captura INAMHI');
  assert.doesNotMatch(workflow,/- name: Activar arranque fiable de la captura INAMHI/,
    'el despliegue no puede activar una captura INAMHI retirada');
  assert.doesNotMatch(workflow,/run: node scripts\/verify-roads\.mjs/,
    'el despliegue no debe bloquearse con descubrimiento vial externo');
  assert.match(workflow,/\/api\/telegram\/status/);
  assert.match(workflow,/\/api\/rain\/status/);
  assert.match(workflow,/\/api\/forecast-daily\/status/);
  assert.match(workflow,/\/api\/vigilancia\/status/);
  assert.match(workflow,/fallosPorProveedor/);
  assert.match(workflow,/Consulta de lectura: no envía Push ni mensajes Telegram/);
  assert.match(guide,/«Implementado manualmente · Wrangler · Token de API»/);
  assert.match(guide,/no significa que el administrador tenga que activar la vigilancia/);
});

test("Cloudflare Cron vigila continuamente y consulta INAMHI aunque SAT no informe lluvia",()=>{
  const cfg=JSON.parse(wrangler);
  assert.deepEqual(cfg.triggers.crons,["* * * * *"]);
  for(const cron of cfg.triggers.crons)assert.deepEqual(cron.split(" ").slice(1),["*","*","*","*"]);
  const scheduled=worker.slice(worker.lastIndexOf("async scheduled("));
  assert.match(scheduled,/Promise\.allSettled\(/);
  assert.match(scheduled,/runNativeMonitor\(/);
  assert.match(scheduled,/checkOfficialWarnings\(/);
  assert.match(scheduled,/checkRoadReports\(/);
});

test("Estado identifica el canal oficial Cloudflare y advertencia vigente independientemente de novedades nuevas",()=>{
  assert.match(app,/INAMHI CAP: vigilancia automática independiente en Cloudflare/);
  assert.match(app,/Una revisión sin novedades nuevas NO significa ausencia de advertencias vigentes/);
  assert.match(app,/async function checkOfficialStatus\(\)/);
  assert.match(app,/apiFetch\("\/api\/official\/status"/);
  assert.match(worker,/if \(path === "\/api\/official\/status"/);
  assert.match(worker,/if \(path === "\/api\/cantonal"/);
  assert.doesNotMatch(app,/INAMHI y SNGR se verifican en otra tarea, no en esta consulta/);
});
