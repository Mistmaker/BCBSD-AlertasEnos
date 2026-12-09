import {readdirSync} from "node:fs";
import {execFileSync} from "node:child_process";
for(const folder of ["src","public","scripts","test"]){
  for(const name of readdirSync(folder))if(/\.m?js$/.test(name))
    execFileSync(process.execPath,["--check",`${folder}/${name}`],{stdio:"inherit"});
}
console.log("Sintaxis JavaScript verificada.");
