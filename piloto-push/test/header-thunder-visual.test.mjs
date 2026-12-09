import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
const html=await readFile(new URL("../public/index.html",import.meta.url),"utf8");
const app=await readFile(new URL("../public/app.js",import.meta.url),"utf8");

test("tormenta visual sólo ante lluvia muy fuerte y extrema",()=>{
  assert.match(html,/data-weather="rain"\]\[data-rainlevel="muy-fuerte"\] \.hero-lightning/);
  assert.match(html,/data-weather="rain"\]\[data-rainlevel="extrema"\] \.hero-lightning/);
  assert.match(html,/\.hero-lightning\{[^}]*opacity:0;visibility:hidden/);
  assert.doesNotMatch(html,/data-rainlevel="leve"\] \.hero-lightning/);
  assert.doesNotMatch(html,/data-rainlevel="moderada"\] \.hero-lightning/);
  assert.match(html,/prefers-reduced-motion:reduce[\s\S]*?\.hero-lightning \.bolt\{animation:none!important/);
  assert.match(html,/Animación ilustrativa, no confirma rayos/);
});
test("el efecto depende sólo de niveles observados, no de un pronóstico",()=>{
  assert.match(app,/header\.dataset\.rainlevel="none"/);
  assert.match(app,/header\.dataset\.rainlevel=rank/);
  assert.match(app,/header\.dataset\.weather="rain"/);
  assert.match(app,/mm>=70\?"extrema":mm>=42\?"muy-fuerte"/);
  assert.match(html,/class="hero-lightning" aria-hidden="true"/);
});
