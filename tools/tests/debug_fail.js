#!/usr/bin/env node
/*
 * debug_fail.js — Depura vectores que fallan la prueba diferencial.
 * Recalcula con el modelo JS, muestra desensamblado y estado inicial.
 * Uso: node tools/tests/debug_fail.js [indice...]
 */
"use strict";
const fs = require("fs");
const path = require("path");
const ref = require("../arm_ref.js");
const { disasmARM } = require("../arm.js");

const exp = JSON.parse(fs.readFileSync(path.join(__dirname, "expected.json"), "utf8"));
const idxs = process.argv.slice(2).map(Number);
const show = idxs.length ? idxs : [1, 8, 15, 40, 62];

for (const i of show){
  const v = exp[i];
  if (!v) continue;
  const instr = v.instr >>> 0;
  console.log(`\n=== #${i} instr=0x${instr.toString(16).padStart(8,"0")} ===`);
  console.log(`  asm: ${disasmARM(instr, 0x08000000)}`);
  console.log(`  I=${((instr>>>25)&1)} opcode=${((instr>>>21)&0xF)} S=${((instr>>>20)&1)} rn=${((instr>>>16)&0xF)} rd=${((instr>>>12)&0xF)} rm=${(instr&0xF)} type=${((instr>>>5)&3)} regshift=${((instr>>>4)&1)} rs=${((instr>>>8)&0xF)} imm12=0x${(instr&0xFFF).toString(16)}`);
  console.log(`  initCPSR=0x${(v.initCPSR>>>0).toString(16)}`);
  // recalcular con modelo JS
  const got = ref.evalARM(instr, { R: v.initR.slice(), CPSR: v.initCPSR });
  // comparar con el "esperado" guardado (debe coincidir, es el mismo modelo)
  const sameExp = JSON.stringify(got.R) === JSON.stringify(v.R) && (got.CPSR>>>0) === (v.CPSR>>>0);
  console.log(`  modelo JS re-ejecuta igual al guardado: ${sameExp}`);
  // differ con el guardado (si no coincide, el RNG/JSON falla)
  if (!sameExp){
    for (let r=0;r<16;r++) if((got.R[r]>>>0)!==(v.R[r]>>>0)) console.log(`    R${r}: re=${(got.R[r]>>>0).toString(16)} saved=${(v.R[r]>>>0).toString(16)}`);
    console.log(`    CPSR: re=${(got.CPSR>>>0).toString(16)} saved=${(v.CPSR>>>0).toString(16)}`);
  }
}
