import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {fileURLToPath} from "node:url";
const headers=readFileSync(fileURLToPath(new URL("../public/_headers",import.meta.url)),"utf8");
function rule(name){
  const value=headers.match(/^\s*Content-Security-Policy:\s*(.+)$/m)?.[1]||"";
  return value.split(";").map(s=>s.trim()).find(s=>s.startsWith(name+" "))||"";
}
test("Waze Live Map oficial puede insertarse desde HTTPS sin habilitar otros marcos",()=>{
  assert.equal(rule("frame-src"),"frame-src https://embed.waze.com");
});
test("La inserción de Waze no modifica reglas de scripts, APIs y protección antiiframe",()=>{
  assert.equal(rule("script-src"),"script-src 'self'");
  assert.equal(rule("connect-src"),"connect-src 'self'");
  assert.equal(rule("frame-ancestors"),"frame-ancestors 'none'");
  assert.equal(rule("object-src"),"object-src 'none'");
  assert.match(headers,/X-Frame-Options: DENY/);
  assert.match(headers,/Referrer-Policy: strict-origin-when-cross-origin/);
});
