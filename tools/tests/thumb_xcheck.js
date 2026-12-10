#!/usr/bin/env node
/*
 * thumb_xcheck.js — Cruce de decodificación: mi decodificador (arm.js disasmThumb)
 * contra la tabla de llvm (NDK) volcada en all_disasm.txt (todas las codificaciones
 * de 16 bits desensambladas con llvm-objdump --triple=thumbv4-none-eabi).
 *
 * Compara: (a) definida/indefinida, (b) mnemotécnico, (c) conjunto de registros,
 * (d) inmediato cuando ambos lo exponen.
 * Uso: node tools/tests/thumb_xcheck.js
 */
"use strict";
const fs = require("fs");
const path = require("path");
const { disasmThumb } = require("../arm.js");

const DIR = path.join(__dirname, "thumb_probe");
const txt = fs.readFileSync(path.join(DIR, "all_disasm.txt"), "utf8");

const ADDR = 0x08000000; // irrelevante: los target's no se comparan

// normaliza texto de instrucción → {defined, mnem, regs[], imm|null}
function norm(text) {
  if (!text || /^\.hword|^<unknown>/i.test(text)) return { defined: false };
  let t = text.toLowerCase().replace(/@.*$/, "").trim();
  const mnemRaw = (t.match(/^[a-z0-9]+/) || ["?"])[0];
  const DP_S = /^(ands|eors|subs|rsbs|adds|adcs|sbcs|orrs|bics|mvns|lsls|lsrs|asrs|rors|negs|muls|movs|cmps)$/;
  const mnem = DP_S.test(mnemRaw) ? mnemRaw.slice(0, -1) : mnemRaw;
  const regs = [];
  const re = /\b(r\d+|sp|lr|pc)\b/g; let m;
  while ((m = re.exec(t))) regs.push(m[0] === "sp" ? 13 : m[0] === "lr" ? 14 : m[0] === "pc" ? 15 : parseInt(m[0].slice(1)));
  let imm = null;
  const mi = t.match(/#0x([0-9a-f]+)|#(\d+)/);
  if (mi) imm = parseInt(mi[1] || mi[2], mi[1] ? 16 : 10);
  // B/BL/SWI: el target en hex largo sin '#' no se compara
  return { defined: true, mnem, regs: [...new Set(regs)].sort((a, b) => a - b), imm };
}

let total = 0, ok = 0, mismatches = [];
for (const line of txt.split(/\r?\n/)) {
  const m = line.match(/^\s*[0-9a-f]+:\s+([0-9a-f]{4})\s\s+(.*)$/);
  if (!m) continue;                      // saltar líneas de pares BL (4 bytes)
  const enc = parseInt(m[1], 16);
  const llvm = norm(m[2]);
  if (!llvm.defined) continue;           // llvm <unknown>: no comparamos
  if (llvm.mnem === "adr") continue;     // texto llvm omite el PC implícito: no comparable
  // nuestro decodificador: disasmThumb sobre el halfword
  let mine = norm(disasmThumb(enc, ADDR, null));
  // BL: mi disasm necesita nextHalf; los prefijos sueltos 0xF000-0xF7FF se saltan
  if (enc >= 0xf000 && enc <= 0xf7ff && !mine.defined) continue;
  if (!mine.defined) { mismatches.push(`0x${enc.toString(16).padStart(4,"0")} llvm="${m[2]}" mine=INDEFINIDA`); continue; }
  total++;
  const MNEM_ALIAS = { swi: "svc", neg: "rsb", ldsb: "ldrsb", ldsh: "ldrsh",
                       ldmia: "ldm", stmia: "stm", bcs: "bhs", bcc: "blo" };
  let mnemEq = mine.mnem === llvm.mnem || MNEM_ALIAS[mine.mnem] === llvm.mnem;
  // LSL#0 se muestra como mov por llvm (pseudo); son la misma codificación
  if (!mnemEq && mine.mnem === "lsl" && mine.imm === 0 && (llvm.mnem === "mov" || llvm.mnem === "movs")) mnemEq = true;
  const sameRegs = JSON.stringify(mine.regs) === JSON.stringify(llvm.regs);
  const sameImm = llvm.imm === null || mine.imm === null || mine.imm === llvm.imm ||
    (["lsl","lsr","asr"].includes(llvm.mnem) && mine.imm === 0 && llvm.imm === 32) ||
    ((mine.mnem === "neg" || llvm.mnem === "rsb") && llvm.imm === 0 && mine.imm === null);
  if (mnemEq && sameRegs && sameImm) ok++;
  else mismatches.push(`0x${enc.toString(16).padStart(4,"0")} llvm="${m[2]}" mine="${disasmThumb(enc, ADDR, null)}" [mnem ${mine.mnem}/${llvm.mnem} regs ${mine.regs}/${llvm.regs} imm ${mine.imm}/${llvm.imm}]`);
}

console.log(`cruzadas: ${total}   coincidentes: ${ok}   divergentes: ${mismatches.length}`);
if (mismatches.length) {
  const groups = {};
  for (const s of mismatches){ const k = s.split(" [")[1] || s; groups[k] = (groups[k]||0)+1; }
  const top = Object.entries(groups).sort((a,b)=>b[1]-a[1]).slice(0,15);
  console.log("agrupadas por tipo:", top.map(([k,v])=>`${v}× ${k}`).join("\n"));
  console.log("\nprimeras 15 muestras:");
  console.log(mismatches.slice(0, 15).join("\n"));
}
