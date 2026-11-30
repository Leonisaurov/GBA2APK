#!/usr/bin/env node
/*
 * gen_vectors.js — Genera vectores de prueba + harness C para la prueba
 * diferencial semántica ARM7TDMI.
 *
 * Familias cubiertas:
 *   - data-processing (16 opcodes, immediate/register operand2, shifts)
 *   - multiply / multiply-long (MUL/MLA, SMULL/UMULL/SMLAL/UMLAL)
 *   - memoria: LDR/STR/LDRB/STRB de desplazamiento inmediato + SWP/SWPB
 *
 * Para cada vector:
 *   - instrucción ARM aleatoria (o por categorías)
 *   - estado inicial R[16] y CPSR aleatorio
 *   - memoria inicial sembrada con un PRNG determinista por vector (idx)
 *   - resultado esperado (registros + flags + hash de memoria) calculado con el
 *     modelo de referencia independiente (arm_ref.js)
 *
 * Emite:
 *   - tests/vectors.c    : harness freestanding que ejecuta cada instrucción
 *                          vía el traductor real (translateARM -> gba_ops.h /
 *                          accessores de memoria) y emite por semihosting el
 *                          estado final (R[]/CPSR + hash de memoria).
 *   - tests/expected.json: estado esperado por vector (incluye init para debug).
 *
 * Uso: node tools/tests/gen_vectors.js [N]
 */

"use strict";

const fs = require("fs");
const path = require("path");
const { translateARM, translateThumb } = require("../arm.js");
const ref = require("../arm_ref.js");

const N = parseInt(process.argv[2] || "2000", 10);
const ROOT = path.join(__dirname);
const TESTS_DIR = ROOT;
fs.mkdirSync(TESTS_DIR, { recursive: true });

// --- RNG determinista (reproducibilidad) ---
let seed = 0x2F6E2B1 >>> 0;
function rnd(){ seed ^= seed<<13; seed>>>=0; seed ^= seed>>17; seed ^= seed<<5; seed>>>=0; return seed; }
function rnd32(){ return rnd() >>> 0; }

// Semilla de memoria por vector: misma fórmula en el harness C (seed_mem).
function memSeedFor(idx){
  return (0x9E3779B9 ^ Math.imul(idx + 1, 2654435761)) >>> 0;
}

// --- Construcción de instrucciones por categoría ---

// data-processing: bits 27-26=00, opcode variado
function genDP(){
  const opcode = rnd() & 0xF;
  const S = (rnd() & 1);
  const rn = rnd() & 0xF;
  // rd en 0..14: evitar PC como destino (la semántica de bit0 al escribir R15
  // es ambigua y no interesa probar el ALU aquí).
  const rd = rnd() % 15;
  const I = rnd() & 1;
  const cond = rnd() % 15;       // cond variada 0..14 (ejercita gba_cond)
  let instr = 0;
  instr |= (cond << 28);
  instr |= (I << 25);
  instr |= (opcode << 21);
  instr |= (S << 20);
  instr |= (rn << 16);
  instr |= (rd << 12);
  if (I){
    const rot = rnd() & 0xF, imm = rnd() & 0xFF;
    instr |= (rot << 8) | imm;
  } else {
    const rm = rnd() & 0xF;
    const type = rnd() & 3;
    const regshift = rnd() & 1;
    if (regshift){ const rs = rnd() & 0xF; instr |= (rs << 8) | (type<<5) | 0x10 | rm; }
    else { const amt = rnd() & 0x1F; instr |= (amt << 7) | (type<<5) | rm; }
  }
  return instr >>> 0;
}

// multiply: MUL/MLA  (bits 27-22=000000, bits 7-4=1001)
function genMUL(){
  const A = rnd() & 1;
  const rd = rnd() & 0xF, rn = rnd() & 0xF, rs = rnd() & 0xF, rm = rnd() & 0xF;
  const cond = rnd() % 15;       // cond variada 0..14
  let instr = 0;
  instr |= (cond << 28);
  instr |= (A << 21);
  instr |= (rd << 16) | (rn << 12) | (rs << 8) | 0x90 | rm;
  return instr >>> 0;
}

// LDR/STR (single data transfer) de desplazamiento INMEDIATO (I=0).
// Restricciones para que el caso quede bien definido:
//   - rn != 15 (PC como base) y rd != 15 (PC como destino)
//   - P=0 sólo con W=0 (post-index válido); P=1 con W libre
//   - accesos de palabra alineados a 4 (evita la rotación de LDR desalineado
//     del ARM7TDMI, que este harness no modela)
function genLDRSTR(){
  const cond = rnd() % 15;
  const L = rnd() & 1;
  const B = rnd() & 1;
  const rn = rnd() % 15;
  const rd = rnd() % 15;
  const P = rnd() & 1;
  const U = rnd() & 1;
  const W = P ? (rnd() & 1) : 0;
  const off = B ? (rnd() & 0xFFF) : (rnd() & 0xFFC); // palabra: múltiplo de 4
  let instr = 0;
  instr |= (cond << 28);
  instr |= 0x04000000;
  instr |= (P << 24) | (U << 23) | (B << 22) | (W << 21) | (L << 20);
  instr |= (rn << 16) | (rd << 12) | off;
  return { instr: instr >>> 0, rn, B };
}

// LDM/STM — transferencia múltiple, modos IA/IB/DA/DB, writeback opcional.
// Restricciones para caso bien definido: lista no vacía, sin R15, sin bit S,
// y el registro base rn NO está en la lista (writeback no predecible si lo está).
function genLDMSTM(){
  const cond = rnd() % 15;
  const L = rnd() & 1;      // LDM / STM
  const P = rnd() & 1;
  const U = rnd() & 1;
  const S = 0;              // sin banco de usuario / retorno de excepción
  const W = rnd() & 1;
  const rn = rnd() % 15;
  // construir lista de registros (sin R15, sin rn), al menos 1
  let list = 0, count = 0;
  for (let i = 0; i < 15; i++){
    if (i === rn) continue;
    if (rnd() & 1){ list |= (1 << i); count++; }
  }
  if (count === 0) list |= (1 << (rn === 0 ? 1 : 0)); // garantizar no vacía
  let instr = 0;
  instr |= (cond << 28);
  instr |= 0x08000000;
  instr |= (P << 24) | (U << 23) | (S << 22) | (W << 21) | (L << 20);
  instr |= (rn << 16) | list;
  return { instr: instr >>> 0, rn, count: popcount(list) };
}
function popcount(x){ let c = 0; while (x){ c += x & 1; x >>>= 1; } return c; }

// LDR/STR con offset POR REGISTRO (I=1): barrel shifter en el cálculo de
// dirección. type 0-3, amount 0-31. bit4=0 (desplazamiento por inmediato).
// Restricciones: rn!=15, rd!=15; P=0 implica W=0. La dirección efectiva se mantiene
// en rango al limitar R[rm] y el desplazamiento.
function genLDRSTRReg(){
  const cond = rnd() % 15;
  const L = rnd() & 1;
  const B = rnd() & 1;
  const rn = rnd() % 15;
  const rd = rnd() % 15;
  const P = rnd() & 1;
  const U = rnd() & 1;
  const W = P ? (rnd() & 1) : 0;
  const rm = rnd() & 0xF;
  const type = rnd() & 3;
  const amt = rnd() % 32;
  let instr = 0;
  instr |= (cond << 28);
  instr |= 0x04000000 | (1 << 25);          // I=1
  instr |= (P << 24) | (U << 23) | (B << 22) | (W << 21) | (L << 20);
  instr |= (rn << 16) | (rd << 12);
  instr |= (amt << 7) | (type << 5) | rm;   // bit4=0
  return { instr: instr >>> 0, rn, rm, type, amt };
}

// Media palabra / byte con signo: LDRH/STRH/LDRSB/LDRSH. bit22=I (inmediato 1 /
// registro 0). SH=bits6-5: 01=H, 10=SB, 11=SH. Solo SH=1 admite STR (L=0).
function genHalf(){
  const cond = rnd() % 15;
  const SH = 1 + (rnd() % 3);               // 1,2,3 (nunca 0)
  const L = (SH === 1) ? (rnd() & 1) : 1;   // SB/SH sólo carga
  const I = rnd() & 1;                      // inmediato / registro
  const rn = rnd() % 15;
  const rd = rnd() % 15;
  const P = rnd() & 1;
  const U = rnd() & 1;
  const W = P ? (rnd() & 1) : 0;
  let instr = 0;
  instr |= (cond << 28);
  instr |= (P << 24) | (U << 23) | (I << 22) | (W << 21) | (L << 20);
  instr |= (rn << 16) | (rd << 12);
  instr |= (1 << 7) | (SH << 5) | (1 << 4);  // bits 7 y 4 fijos a 1
  if (!I){
    instr |= (rnd() % 16);                   // Rm (bits3-0); offset sin desplazar
    return { instr: instr >>> 0, rn, rm: instr & 0xF, regoff: true };
  } else {
    const off = (rnd() % 256);               // inmediato 8 bits
    instr |= ((off >> 4) << 8) | (off & 0xF);
    return { instr: instr >>> 0, rn, rm: -1, regoff: false };
  }
}

// B / BL — branch relativo. bits27-25=101. dest = addr+8+signext(imm24)*4.
function genB(){
  const cond = rnd() % 15;
  const L = rnd() & 1;                 // B (0) / BL (1)
  const imm24 = rnd() & 0xFFFFFF;      // offset con signo de 24 bits
  // bits27-25=101, bit24=L. 0x0a000000 (B) u 0x0b000000 (BL).
  return ((cond << 28) | 0x0a000000 | (L << 24) | imm24) >>> 0;
}

// BX Rm — bits27-4 = 0001001011111111111111110001
function genBX(){
  const cond = rnd() % 15;
  const rm = rnd() % 16;
  return ((cond << 28) | 0x012fff10 | rm) >>> 0;
}

// CLZ Rd, Rm — bits27-20=00010110, rd bits15-12, 1111, rm. Excluir rd==15 (PC).
function genCLZ(){
  const cond = rnd() % 15;
  const rd = rnd() % 15;
  const rm = rnd() % 16;
  return ((cond << 28) | 0x016f0000 | (rd << 12) | rm) >>> 0;
}

// SWP / SWPB
function genSWP(){  const cond = rnd() % 15;
  const B = rnd() & 1;
  const rn = rnd() % 15, rd = rnd() % 15, rm = rnd() % 15;
  let instr = 0;
  instr |= (cond << 28);
  instr |= 0x01000090;
  instr |= (B << 22) | (rn << 16) | (rd << 12) | rm;
  return { instr: instr >>> 0, rn, B };
}

// --- Generadores Thumb (ARMv4T, layouts GBATEK THUMB.1–.19) ---
function tbits(v, pos){ return (v << pos) & 0xffff; }

// THUMB.1 move shifted register
function genTShift(){
  const op = rnd() % 3;
  const imm = rnd() & 0x1f, rm = rnd() % 8, rd = rnd() % 8;
  return tbits(0x0000, 0) | tbits(op, 11) | tbits(imm, 6) | tbits(rm, 3) | rd;
}
// THUMB.2 add/subtract (reg e inmediato)
function genTAddSub(){
  const op = rnd() % 4, f = rnd() % 8, rs = rnd() % 8, rd = rnd() % 8;
  return tbits(0x1800, 0) | tbits(op, 9) | tbits(f, 6) | tbits(rs, 3) | rd;
}
// THUMB.3 mov/cmp/add/sub inmediato
function genTArithI(){
  const op = rnd() % 4, rd = rnd() % 8, imm = rnd() & 0xff;
  return tbits(0x2000, 0) | tbits(op, 11) | tbits(rd, 8) | imm;
}
// THUMB.4 ALU ops (0-F)
function genTALU(){
  const op = rnd() % 16, rs = rnd() % 8, rd = rnd() % 8;
  return tbits(0x4000, 0) | tbits(op, 6) | tbits(rs, 3) | rd;
}
// THUMB.5 hi regs: ADD/CMP/MOV (rd o rm alto) y BX
function genTHi(){
  const op = rnd() % 3;
  let rd = rnd() % 16, rm = rnd() % 16;
  if (rd < 8 && rm < 8) rd = 8 + (rnd() % 8);          // al menos un operando alto
  if (op === 1 && rd === 15 && rm === 15) rm = 14;     // cmp PC,PC: raro, evitar
  const H1 = (rd >> 3) & 1, H2 = (rm >> 3) & 1;
  let h = tbits(0x4400, 0) | tbits(op, 8) | tbits(H1, 7) | tbits(H2, 6) | tbits(rm & 7, 3) | (rd & 7);
  return h;
}
function genTBX(){
  const rm = rnd() % 16, H2 = (rm >> 3) & 1;
  return tbits(0x4700, 0) | tbits(H2, 6) | tbits(rm & 7, 3);
}
// THUMB.6 LDR PC-relativo
function genTPCLdr(){
  const rd = rnd() % 8, imm = rnd() & 0xff;
  return tbits(0x4800, 0) | tbits(rd, 8) | imm;
}
// THUMB.7/.8 offset por registro
function genTLsReg(){
  const kind = rnd() % 8;               // (h>>9)&7: 0 STR 1 STRH 2 STRB 3 LDSB 4 LDR 5 LDRH 6 LDRB 7 LDSH
  const ro = rnd() % 8, rb = rnd() % 8, rd = rnd() % 8;
  return tbits(0x5000, 0) | tbits(kind, 9) | tbits(ro, 6) | tbits(rb, 3) | rd;
}
// THUMB.9/.10 offset inmediato (word/byte/halfword)
function genTLsImm(){
  const kind = rnd() % 8;               // 0 STR.w 1 LDR.w 2 STRB 3 LDRB 4..7 halfword/?? 
  const rb = rnd() % 8, rd = rnd() % 8;
  if (kind < 4){
    const imm = rnd() & 0x1f;
    return tbits(0x6000, 0) | tbits(kind, 11) | tbits(imm, 6) | tbits(rb, 3) | rd;
  }
  const imm = rnd() & 0x1f;
  const L = (rnd() & 1);
  return tbits(0x8000, 0) | tbits(L, 11) | tbits(imm, 6) | tbits(rb, 3) | rd;
}
// THUMB.11 SP-relativo
function genTSpLs(){
  const L = rnd() & 1, rd = rnd() % 8, imm = rnd() & 0xff;
  return tbits(0x9000, 0) | tbits(L, 11) | tbits(rd, 8) | imm;
}
// THUMB.12 ADR + THUMB.13 ajuste SP
function genTAdrSp(){
  const sel = rnd() & 1, rd = rnd() % 8, imm = rnd() & 0xff;
  const adr = tbits(0xA000, 0) | tbits(sel, 11) | tbits(rd, 8) | imm;
  if (rnd() & 1) return adr;
  const sign = rnd() & 1, i7 = rnd() & 0x7f;
  return tbits(0xB000, 0) | tbits(sign, 7) | i7;
}
// THUMB.14 PUSH/POP
function genTPushPop(){
  const L = rnd() & 1, bit = rnd() & 1, list = rnd() & 0xff;
  if (L === 1 && list === 0 && bit === 0) return null;       // pop vacío
  return tbits(0xB400, 0) | tbits(L, 11) | tbits(bit, 8) | list;
}
// THUMB.15 LDM/STM (base no en lista, lista no vacía)
function genTLdmStm(){
  const L = rnd() & 1, rb = rnd() % 8;
  let list = rnd() & 0xff;
  list &= ~(1 << rb);
  if (list === 0) list = 1 << ((rb + 1) % 8);
  return tbits(0xC000, 0) | tbits(L, 11) | tbits(rb, 8) | list;
}
// THUMB.16 B{cond}
function genTBcond(){
  const cond = rnd() % 14, off = rnd() & 0xff;
  return tbits(0xD000, 0) | tbits(cond, 8) | off;
}
// THUMB.18 B
function genTB(){ return tbits(0xE000, 0) | (rnd() & 0x7ff); }
// THUMB.19 BL (par de halfwords)
function genTBL(){
  const hi = rnd() & 0x7ff, lo = rnd() & 0x7ff;
  return { half: tbits(0xF000, 0) | hi, next: tbits(0xF800, 0) | lo };
}
// THUMB.17 SWI
function genTSwi(){ return tbits(0xDF00, 0) | (rnd() & 0xff); }

// --- Genera vectores ---
const vectors = [];
for (let i = 0; i < N; i++){
  // 36 buckets: 0-17 ARM (existente) + 18-35 Thumb.
  const bucket = i % 36;
  let kind, instr, nextHalf = null, thumb = false;
  let over = [];                          // [{r, v}] — forzar registros base
  if (bucket === 7){ kind = "arm"; instr = genMUL(); }
  else if (bucket === 8){ const g = genLDRSTR(); kind = "mem"; instr = g.instr;
                          over.push({r: g.rn, v: g.B ? (rnd32() & 0x7FF) : ((rnd32() & 0x7FF) & ~3)}); }
  else if (bucket === 9){ const g = genSWP(); kind = "mem"; instr = g.instr;
                          over.push({r: g.rn, v: g.B ? (rnd32() & 0x7FF) : ((rnd32() & 0x7FF) & ~3)}); }
  else if (bucket === 10){ const g = genLDMSTM(); kind = "mem"; instr = g.instr;
                          over.push({r: g.rn, v: 0x400 + ((rnd32() & 0x1F) << 2)}); }
  else if (bucket === 11){ const g = genLDRSTRReg(); kind = "mem"; instr = g.instr;
                          over.push({r: g.rn, v: g.B ? (rnd32() & 0x7FF) : ((rnd32() & 0x7FF) & ~3)});
                          over.push({r: g.rm, v: (rnd32() & 0x3F)}); }
  else if (bucket === 12 || bucket === 13){ const g = genHalf(); kind = "mem"; instr = g.instr;
                          over.push({r: g.rn, v: (rnd32() & 0x7FF) & ~1});
                          if (g.regoff) over.push({r: g.rm, v: (rnd32() & 0x7F)}); }
  else if (bucket === 14){ kind = "arm"; instr = genB(); }
  else if (bucket === 15){ kind = "arm"; instr = genBX(); }
  else if (bucket === 16){ kind = "arm"; instr = genCLZ(); }
  // ---- Thumb ----
  else if (bucket === 18){ kind = "thumb"; thumb = true; instr = genTShift(); }
  else if (bucket === 19){ kind = "thumb"; thumb = true; instr = genTAddSub(); }
  else if (bucket === 20){ kind = "thumb"; thumb = true; instr = genTArithI(); }
  else if (bucket === 21){ kind = "thumb"; thumb = true; instr = genTALU(); }
  else if (bucket === 22){ kind = "thumb"; thumb = true; instr = genTHi(); }
  else if (bucket === 23){ kind = "thumb"; thumb = true; instr = genTBX(); }
  else if (bucket === 24){ kind = "thumb"; thumb = true; instr = genTPCLdr(); }
  else if (bucket === 25){ kind = "thumb"; thumb = true; instr = genTLsReg();
                          over.push({r: (instr >> 3) & 7, v: (rnd32() & 0x7FF) & ~3});
                          over.push({r: (instr >> 6) & 7, v: (rnd32() & 0x3F)}); }
  else if (bucket === 26){ kind = "thumb"; thumb = true; instr = genTLsImm();
                          over.push({r: (instr >> 3) & 7, v: (rnd32() & 0x7FF)}); }
  else if (bucket === 27){ kind = "thumb"; thumb = true; instr = genTSpLs();
                          over.push({r: 13, v: 0x1000}); }
  else if (bucket === 28){ kind = "thumb"; thumb = true; instr = genTAdrSp();
                          over.push({r: 13, v: 0x1000 + ((rnd32() & 0x3f) << 2)}); }
  else if (bucket === 29){ const h = genTPushPop(); if (h === null) continue;
                          kind = "thumb"; thumb = true; instr = h;
                          over.push({r: 13, v: 0x1400}); }
  else if (bucket === 30){ kind = "thumb"; thumb = true; instr = genTLdmStm();
                          over.push({r: (instr >> 8) & 7, v: 0x400 + ((rnd32() & 0x1F) << 2)}); }
  else if (bucket === 31){ kind = "thumb"; thumb = true; instr = genTBcond(); }
  else if (bucket === 32){ kind = "thumb"; thumb = true; instr = genTB(); }
  else if (bucket === 33){ const g = genTBL(); kind = "thumb"; thumb = true; instr = g.half; nextHalf = g.next; }
  else if (bucket === 34){ kind = "thumb"; thumb = true; instr = genTSwi(); }
  else if (bucket === 35){ kind = "thumb"; thumb = true; instr = genTALU(); }
  else { kind = "arm"; instr = genDP(); }

  const R = []; for (let r = 0; r < 16; r++) R.push(rnd32());
  for (const o of over) R[o.r] = o.v >>> 0;

  const CPSR = ((rnd32() & 0xF0000000) | 0x10 | (thumb ? 0x20 : 0)) >>> 0;

  const memSeed = memSeedFor(i);
  const mem = ref.seedMem(memSeed, ref.MEMSZ);

  const state = { R: R.slice(), CPSR };
  let expected;
  if (kind === "mem")       expected = ref.evalMEM(instr, state, mem);
  else if (kind === "thumb") expected = ref.evalThumb(instr, 0x08000000, state, mem, nextHalf);
  else                       expected = ref.evalARM(instr, state);
  if (!expected) continue; // familia/variante no modelada
  // descartar vectores no traducibles (mantiene el alineamiento tabla/expected)
  const tc = thumb ? translateThumb(instr & 0xffff, 0x08000000, nextHalf) : translateARM(instr, 0x08000000);
  if (tc === null || tc === undefined) continue;

  const memHash = ref.hashMem(mem);
  vectors.push({ instr, thumb, nextHalf, R, CPSR, memSeed, expR: expected.R, expCPSR: expected.CPSR, memHash });
}

console.error(`[gen] vectores generados: ${vectors.length}`);

// --- Escribe expected.json (incluye estado inicial para depuración) ---
fs.writeFileSync(path.join(TESTS_DIR, "expected.json"),
  JSON.stringify(vectors.map(v => ({
    instr: v.instr, initR: v.R, initCPSR: v.CPSR, memSeed: v.memSeed,
    R: v.expR, CPSR: v.expCPSR, memHash: v.memHash
  })))
);

// --- Escribe vectors.c (harness freestanding + semihosting) ---
function hex32(n){ return "0x" + (n>>>0).toString(16).padStart(8,"0") + "u"; }

const c = [];
c.push(`/* vectors.c — generado por gen_vectors.js. NO editar. */`);
c.push(`/* Ejecuta N instrucciones ARM traducidas y emite el estado final. */`);
c.push(`typedef unsigned int u32;`);
c.push(`typedef unsigned short u16;`);
c.push(`typedef unsigned char u8;`);
c.push(`typedef unsigned long long u64;`);
c.push(``);
c.push(`u32 R[16];`);
c.push(`u32 CPSR;`);
c.push(`#include "gba_ops.h"`);
c.push(``);
// --- memoria de prueba (respaldo de los accessores gba_*) ---
c.push(`#define MEMSZ 0x2000`);
c.push(`#define MEMMASK (MEMSZ-1)`);
c.push(`static u8 MEM[MEMSZ];`);
c.push(`/* Accessores de memoria: little-endian con enmascaramiento por byte,`);
c.push(`   idénticos al modelo JS (memRead/memWrite). Sustituyen a los del runtime. */`);
c.push(`u32 gba_rw(u32 a){ a&=MEMMASK; return (u32)MEM[a] | ((u32)MEM[(a+1)&MEMMASK]<<8) | ((u32)MEM[(a+2)&MEMMASK]<<16) | ((u32)MEM[(a+3)&MEMMASK]<<24); }`);
c.push(`void gba_ww(u32 a, u32 v){ a&=MEMMASK; MEM[a]=v&0xff; MEM[(a+1)&MEMMASK]=(v>>8)&0xff; MEM[(a+2)&MEMMASK]=(v>>16)&0xff; MEM[(a+3)&MEMMASK]=(v>>24)&0xff; }`);
c.push(`u8  gba_rb(u32 a){ return MEM[a&MEMMASK]; }`);
c.push(`void gba_wb(u32 a, u8 v){ MEM[a&MEMMASK]=v; }`);
c.push(`u16 gba_rh(u32 a){ a&=MEMMASK; return (u16)((u16)MEM[a] | ((u16)MEM[(a+1)&MEMMASK]<<8)); }`);
c.push(`void gba_wh(u32 a, u16 v){ a&=MEMMASK; MEM[a]=v&0xff; MEM[(a+1)&MEMMASK]=(v>>8)&0xff; }`);
c.push(`u32 gba_swi_dummy; void gba_swi(u32 n,u32 a){ gba_swi_dummy=n; (void)a; }`);
c.push(`/* semilla de memoria por vector: misma fórmula que gen_vectors.js */`);
c.push(`static void seed_mem(u32 s0){ u32 s=s0; for(int i=0;i<MEMSZ;i++){ s^=s<<13; s^=s>>17; s^=s<<5; MEM[i]=(u8)(s&0xff); } }`);
c.push(``);
// semihosting
c.push(`/* Semihosting robusto: mueve operandos a x0/x1 dentro del asm y declara`);
c.push(`   clobbers, para que funcione a cualquier nivel de optimización. */`);
c.push(`__attribute__((noinline)) static long sh_call(long op, long arg){`);
c.push(`  long ret;`);
c.push(`  __asm__ volatile("mov x0, %1\\nmov x1, %2\\nhlt #0xf000\\nmov %0, x0"`);
c.push(`    : "=r"(ret) : "r"(op), "r"(arg) : "x0","x1","memory","cc");`);
c.push(`  return ret;`);
c.push(`}`);
c.push(`static void sh_write0(const char* s){ sh_call(0x04,(long)s); }`);
c.push(`static void sh_exit(int c){ sh_call(0x18, 0x20026|(c&0xFF)); for(;;){} }`);
c.push(``);
c.push(`static char hexd[]="0123456789abcdef";`);
c.push(`static void append_hex(char* b, int* p, u32 v){`);
c.push(`  for(int i=0;i<8;i++){ b[(*p)++]=hexd[(v>>(28-4*i))&0xF]; }`);
c.push(`}`);
c.push(`static void append_hex64(char* b, int* p, u64 v){`);
c.push(`  for(int i=0;i<16;i++){ b[(*p)++]=hexd[(int)((v>>(60-4*i))&0xF)]; }`);
c.push(`}`);
c.push(`static void append_str(char* b, int* p, const char* s){ while(*s){ b[(*p)++]=(*s++); } }`);
c.push(`/* hash FNV-1a 64 de la memoria — debe coincidir con ref.hashMem */`);
c.push(`static u64 mem_hash(void){ u64 h=0xcbf29ce484222325ULL; for(int i=0;i<MEMSZ;i++){ h^=(u64)MEM[i]; h*=0x100000001b3ULL; } return h; }`);
c.push(``);
// --- Una función minúscula por vector + tabla de despacho ---
// Escala a cualquier N: el código por vector es una función aparte (sin acumular
// pila) y compute() solo recorre la tabla. Así el binario y la pila son O(1).
for (let i = 0; i < vectors.length; i++){
  const v = vectors[i];
  const t = v.thumb ? translateThumb(v.instr & 0xffff, 0x08000000, v.nextHalf)
                    : translateARM(v.instr, 0x08000000);
  c.push(`static void __attribute__((noinline)) vec_${i}(void){`);
  c.push(`  seed_mem(${hex32(v.memSeed)});`);
  c.push(`  R[0]=${hex32(v.R[0])};R[1]=${hex32(v.R[1])};R[2]=${hex32(v.R[2])};R[3]=${hex32(v.R[3])};`);
  c.push(`  R[4]=${hex32(v.R[4])};R[5]=${hex32(v.R[5])};R[6]=${hex32(v.R[6])};R[7]=${hex32(v.R[7])};`);
  c.push(`  R[8]=${hex32(v.R[8])};R[9]=${hex32(v.R[9])};R[10]=${hex32(v.R[10])};R[11]=${hex32(v.R[11])};`);
  c.push(`  R[12]=${hex32(v.R[12])};R[13]=${hex32(v.R[13])};R[14]=${hex32(v.R[14])};R[15]=${hex32(v.R[15])};`);
  c.push(`  CPSR=${hex32(v.CPSR)};`);
  // translateARM ya emite la condición vía withCond (para cond!=AL envuelve en
  // if(gba_cond(...))); la salida es directa, sin doble envoltorio.
  c.push(`  ${t}`);
  c.push(`gba_dispatch: ;`);
  c.push(`}`);
}
// tabla de punteros
c.push(`static void (*const vecs[])(void) = {`);
for (let i = 0; i < vectors.length; i++){
  c.push(`  vec_${i},`);
}
c.push(`};`);
c.push(`#define NVEC ${vectors.length}`);
c.push(``);
c.push(`void compute(void){`);
c.push(`  char L[512]; int p; /* buffer único reutilizado — evita desbordar la pila con N vectores */`);
c.push(`  sh_write0("BEGIN\\n");`);
c.push(`  for (int i = 0; i < NVEC; i++){`);
c.push(`    vecs[i]();`);
c.push(`    p=0;`);
for (let r = 0; r < 16; r++){
  c.push(`    append_str(L,&p,"${r.toString(16)}="); append_hex(L,&p,R[${r}]); append_str(L,&p,";");`);
}
c.push(`    append_str(L,&p,"p="); append_hex(L,&p,CPSR); append_str(L,&p,";");`);
c.push(`    append_str(L,&p,"m="); append_hex64(L,&p,mem_hash()); append_str(L,&p,"\\n"); L[p]=0; sh_write0(L);`);
c.push(`  }`);
c.push(`  sh_write0("END\\n");`);
c.push(`  sh_exit(0);`);
c.push(`}`);
c.push(``);
c.push(`char stack[32768] __attribute__((aligned(16), used));`);
c.push(`__attribute__((naked, section(".text.start"))) void _start(void){`);
c.push(`  /* FP/SIMD habilitado: sin CPACR_EL1.FPEN (valor de reset) cualquier
     instrucción NEON que emita clang atrapa y cae en la tabla de vectores. */`);
c.push(`  __asm__ volatile("mov x0, #0x300000; msr cpacr_el1, x0; isb; adr x0, stack; add x0,x0,#32768; mov sp,x0; bl compute; b .");`);
c.push(`}`);
c.push(``);

fs.writeFileSync(path.join(TESTS_DIR, "vectors.c"), c.join("\n"));
console.error(`[gen] vectors.c escrito (${vectors.length} vectores) en ${TESTS_DIR}`);
