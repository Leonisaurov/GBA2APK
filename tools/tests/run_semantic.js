#!/usr/bin/env node
/*
 * run_semantic.js — Ejecuta la prueba diferencial semántica ARM7TDMI.
 *
 * 1. Genera vectores + harness C (gen_vectors.js)
 * 2. Compila vectors.c -> ELF aarch64 freestanding (clang NDK)
 * 3. Ejecuta bajo qemu-system-aarch64 (semihosting) y captura la salida
 * 4. Compara el estado final real (C compilado) vs el modelo de referencia JS
 *
 * Uso: node tools/tests/run_semantic.js [N]
 */

"use strict";

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { execFileSync, spawnSync } = require("child_process");
const eco = require("../eco.js");
const chrono = require("../chrono.js");

eco.banner();

const N = process.argv[2] || "2000";
const DIR = __dirname;
const CLANG = "C:\\Users\\leoni\\Android\\Sdk\\ndk\\26.1.10909125\\toolchains\\llvm\\prebuilt\\windows-x86_64\\bin\\clang.exe";
const QEMU = "C:\\Program Files\\QEMU\\qemu-system-aarch64.exe";
const OPS = path.join(DIR, "..", "..", "android", "cpp", "gba_ops.h");

// 1. generar vectores
console.error("[run] generando vectores...");
chrono.time("gen vectores", () => execFileSync(process.execPath, [path.join(DIR, "gen_vectors.js"), N], { stdio: "inherit" }));

const vectorsC = path.join(DIR, "vectors.c");
const out = path.join(DIR, "qemu.out");
const err = path.join(DIR, "qemu.err");

// 2. compilar (con caché por hash del harness + entradas que lo generan)
const hash = crypto.createHash("sha256");
hash.update(fs.readFileSync(vectorsC));
hash.update(fs.readFileSync(path.join(DIR, "..", "..", "android", "cpp", "gba_ops.h")));
hash.update(fs.readFileSync(path.join(DIR, "gen_vectors.js")));
hash.update(fs.readFileSync(path.join(DIR, "..", "arm.js")));
const key = hash.digest("hex").slice(0, 16);
const elf = path.join(DIR, `cache`, `vectors.${key}.elf`);
fs.mkdirSync(path.join(DIR, "cache"), { recursive: true });
if (!fs.existsSync(elf)) {
  console.error("[run] compilando vectors.c -> aarch64 ELF (sin caché)...");
  const ccArgs = [
    "--target=aarch64-linux-android24", "-static", "-nostdlib", "-ffreestanding",
    // -O0: el objetivo es validar SEMÁNTICA instrucción a instrucción, no
    // rendimiento (la prueba differential compara estado final exacto).
    // -mstrict-align: con el MMU apagado en EL1, un acceso desalineado de 64
    // bits aborta (alignment fault) — ver ccache.js.
    "-O0", "-fno-strict-aliasing", "-mstrict-align",
    `-I${path.dirname(OPS)}`,
    "-Wl,-Ttext=0x40000800", "-Wl,-e,_start",
    "-o", elf + ".tmp", vectorsC,
  ];
  const cc = chrono.time("compilar", () => spawnSync(CLANG, ccArgs, { encoding: "utf8" }));
  if (cc.status !== 0){
    console.error("[run] ERROR de compilación:\n" + (cc.stdout||"") + (cc.stderr||""));
    process.exit(2);
  }
  fs.renameSync(elf + ".tmp", elf);
  // mantener solo los 6 ELF más recientes
  const dir = path.join(DIR, "cache");
  const elfs = fs.readdirSync(dir).filter(f => f.startsWith("vectors."))
    .map(f => ({ f, t: fs.statSync(path.join(dir, f)).mtimeMs }))
    .sort((a, b) => b.t - a.t);
  for (const old of elfs.slice(6)) fs.unlinkSync(path.join(dir, old.f));
} else {
  console.error("[run] ELF cacheado: " + path.basename(elf));
}
console.error("[run] compilación OK");

// 3. ejecutar bajo qemu (con timeout por seguridad)
console.error("[run] ejecutando bajo qemu-system-aarch64...");
const q = chrono.time("qemu", () => spawnSync(QEMU, [
  "-machine","virt","-cpu","cortex-a53","-m","256M",
  "-nographic","-semihosting","-kernel",elf, ...eco.qemuArgs(),
], { encoding: "utf8", timeout: eco.scaleMs(600000), maxBuffer: 256 * 1024 * 1024 }));
chrono.begin("comparar");

// la salida de semihosting va a stderr
const stderr = (q.stderr || "") + (fs.existsSync(err) ? fs.readFileSync(err,"utf8") : "");
const stdout = (q.stdout || "");
const stream = (stderr + "\n" + stdout);
if (!stream.includes("BEGIN")){
  console.error("[run] ERROR: no se capturó salida BEGIN de qemu. exit=" + q.status);
  console.error(stream.slice(0, 500));
  process.exit(3);
}

// 4. parsear y comparar
const expected = JSON.parse(fs.readFileSync(path.join(DIR, "expected.json"), "utf8"));
const lines = stream.split(/\r?\n/).filter(l => /^[0-9a-f]=/.test(l.trim()));
console.error(`[run] vectores ejecutados (capturados): ${lines.length} / esperados: ${expected.length}`);

let pass = 0, fail = 0, firstFails = [];
for (let i = 0; i < Math.min(lines.length, expected.length); i++){
  const parts = lines[i].trim().split(";");
  const got = {}; let gotF = null; let gotM = null;
  for (const p of parts){
    if (!p) continue;
    const eq = p.indexOf("=");
    const k = p.slice(0, eq), v = p.slice(eq+1);
    if (k === "p") gotF = parseInt(v, 16) >>> 0;
    else if (k === "m") gotM = v;              // hash de memoria (16 hex)
    else got[parseInt(k,16)] = parseInt(v,16) >>> 0;
  }
  const exp = expected[i];
  // comparar registros 0-15, flags (solo NZCV, bits 31-28) y memoria (hash)
  let ok = true; const diffs = [];
  for (let r = 0; r < 16; r++){
    if (got[r] !== (exp.R[r]>>>0)){ ok = false; diffs.push(`R${r}: got=${(got[r]>>>0).toString(16)} exp=${(exp.R[r]>>>0).toString(16)}`); }
  }
  const gotNZCV = (gotF>>>0) & 0xF0000000;
  const expNZCV = (exp.CPSR>>>0) & 0xF0000000;
  if (gotNZCV !== expNZCV){ ok = false; diffs.push(`NZCV: got=${gotNZCV.toString(16)} exp=${expNZCV.toString(16)}`); }
  if (exp.memHash !== undefined){
    if (gotM !== exp.memHash){ ok = false; diffs.push(`MEM: got=${gotM} exp=${exp.memHash}`); }
  }
  if (ok) pass++;
  else { fail++; if (firstFails.length < 12){
    const instr = expected[i].instr;
    firstFails.push(`  #${i} instr=0x${(instr>>>0).toString(16)}\n` + diffs.map(d=>"      "+d).join("\n"));
  } }
}

chrono.tick("comparar");
chrono.report(`differential N=${N}`);
console.error("");
console.error("==========================================");
console.error(` PRUEBA SEMÁNTICA DIFERENCIAL (QEMU)`);
console.error(`   capturados: ${lines.length} / esperados: ${expected.length}`);
console.error(`   pass: ${pass}`);
console.error(`   fail: ${fail}`);
console.error("==========================================");
if (lines.length < expected.length){
  console.error(`ERROR: solo se capturaron ${lines.length} de ${expected.length} vectores (salida truncada).`);
  process.exit(4);
}
if (fail > 0){
  console.error("Primeros fallos:");
  console.error(firstFails.join("\n"));
  process.exit(1);
} else {
  console.error("TODO OK: el C compilado coincide con el modelo de referencia.");
}
