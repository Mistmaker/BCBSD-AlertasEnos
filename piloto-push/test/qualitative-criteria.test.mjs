import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";

const html=await readFile(new URL("../public/index.html",import.meta.url),"utf8");
const app=await readFile(new URL("../public/app.js",import.meta.url),"utf8");

const criteria=html.slice(html.indexOf('<section class="card" id="qualitativeCriteria"'),
  html.indexOf('id="cantonalPanel"'));
const ids=["lluvias","rios","masa","calor","deficit"];

test("los criterios cualitativos están inmediatamente debajo de Cómo interpretamos los avisos",()=>{
  const old=html.indexOf("<h2>Cómo interpretamos los avisos</h2>");
  const scale=html.indexOf('class="legend"',old);
  const end=html.indexOf('</section>',scale);
  const newCriteria=html.indexOf('id="qualitativeCriteria"');
  const cantonal=html.indexOf('id="cantonalPanel"');
  assert.ok(old>=0 && scale>old && newCriteria>end && cantonal>newCriteria);
  assert.equal((html.match(/id="qualitativeCriteria"/g)||[]).length,1);
  assert.match(criteria,/criterios cualitativos para comunicar amenazas ENOS/i);
});

test("la guía conserva cinco amenazas cualitativas e incorpora una lámina de vientos",()=>{
  const threats=[...criteria.matchAll(/<details class="hazard-guide" data-threat="([^"]+)"([^>]*)>/g)];
  assert.deepEqual(threats.filter(x=>x[1]!=="vientos").map(x=>x[1]),ids);
  assert.equal(threats.filter(x=>x[1]==="vientos").length,1);
  assert.match(criteria,/src="\/guias\/escala-vientos\.png"/);
  assert.match(criteria,/Avisos desde 39 km\/h/);
  assert.match(threats[0][2],/\bopen\b/); // Lluvias visibles al abrir, otras contraíbles.
  assert.equal((criteria.match(/<\/details>/g)||[]).length,6);
  // Ríos usa la escala SAT aprobada (5 niveles); las otras cuatro amenazas, 4 niveles.
  assert.equal((criteria.match(/class="hazard-level level-[0-4]"/g)||[]).length,21);
  for(let i=0;i<5;i++){
    const opening=criteria.indexOf('data-threat="'+ids[i]+'"');
    const closing=criteria.indexOf('</details>',opening);
    const sub=criteria.slice(opening,closing);
    if(ids[i]==="rios"){
      assert.equal((sub.match(/class="hazard-level level-[0-4]"/g)||[]).length,5);
      for(const t of [/⚪ Sin alerta · hasta 1,99 m/,/🟡 Alerta amarilla · 2,00–2,48 m/,/🟠 Alerta naranja · 2,49–2,99 m/,
        /🔴 Alerta roja · 3,00–3,99 m/,/🔴🚨 Creciente extrema · 4,00 m o más/])assert.match(sub,t);
    }else{
      assert.equal((sub.match(/class="hazard-level level-[0-3]"/g)||[]).length,4);
      assert.match(sub,/>Sin alerta</);
      assert.match(sub,/>Aviso</);
      assert.match(sub,/>Advertencia</);
      assert.match(sub,/>Alerta</);
    }
    assert.match(sub,/role="list"/);
    assert.match(sub,/<summary>/);
  }
});

test("las cinco amenazas usan términos coherentes con las referencias del usuario",()=>{
  for(const term of [
    "Lluvias","Desbordamiento de cuerpos hídricos","Movimientos en masa",
    "Olas de calor","Déficit hídrico",
    "Evacuación inminente","Alistamiento comunitario","Ascenso significativo","Inestabilidad importante",
    "Calor extremo prolongado","Escasez severa"
  ])assert.ok(criteria.includes(term),term);
});

test("criterios son orientación, no activaciones automáticas ni alertas oficiales",()=>{
  assert.match(criteria,/no una alerta en curso/i);
  assert.match(criteria,/no representan mediciones actuales, pronósticos ni alertas oficiales/i);
  assert.match(criteria,/Una lluvia intensa no confirma por sí sola inundaciones/i);
  assert.doesNotMatch(criteria,/id="activate"|id="testButton"|id="unsubscribe"/);
  assert.match(app,/el\("tabAlerts"\)/);
});

test("diseño accesible iPhone: acordeones nativos, leyenda y dos columnas móviles",()=>{
  assert.match(criteria,/aria-labelledby="qualitativeTitle"/);
  assert.match(criteria,/class="criteria-scale" aria-label=/);
  assert.match(html,/\.hazard-levels\{display:grid;grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);
  assert.match(html,/@media\(min-width:680px\)\{\.hazard-levels\{grid-template-columns:repeat\(4,minmax\(0,1fr\)\)/);
  assert.match(html,/@media\(prefers-reduced-motion:reduce\)/);
  assert.equal((html.match(/class="hazard-chevron"/g)||[]).length,6);
});

