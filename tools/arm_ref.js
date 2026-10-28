#!/usr/bin/env node
/*
 * arm_ref.js — Modelo de referencia INDEPENDIENTE de la semántica ARM7TDMI.
 *
 * Sirve como "golden model" para las pruebas diferenciales: se ejecuta el C
 * traducido bajo QEMU y se compara contra este modelo en JS. Está escrito de
 * forma independiente (expresiones BigInt/>>>0) para que no comparta errores
 * de implementación con gba_ops.h.
 */

"use strict";

const N = 1n << 31n;
const M32 = 0xFFFFFFFFn;
function u32(x){
  if (typeof x === "bigint") return Number(x & M32);
  return x >>> 0;
}

// Shifter con carry-out. type 0=LSL 1=LSR 2=ASR 3=ROR. Devuelve {value, carry}
function shifter(v, type, amount, cIn){
  v = u32(v);
  let carry = cIn;
  if (amount === 0){
    if (type === 0) return { value: v, carry };
    if (type === 1){ carry = (v >>> 31) & 1; return { value: 0, carry }; }
    if (type === 2){ carry = (v >>> 31) & 1; return { value: (v>>>31)?0xFFFFFFFF:0, carry }; }
    // RRX
    carry = (v >>> 31) & 1;
    return { value: ((v>>>1) | (cIn<<31)) >>> 0, carry };
  }
  if (type === 0){ // LSL
    if (amount < 32){ carry = (v >>> (32-amount)) & 1; return { value: u32(v*2**amount), carry }; }
    if (amount === 32){ carry = v & 1; return { value: 0, carry }; }
    return { value: 0, carry: 0 };
  }
  if (type === 1){ // LSR
    if (amount < 32){ carry = (v >>> (amount-1)) & 1; return { value: v >>> amount, carry }; }
    if (amount === 32){ carry = (v>>>31)&1; return { value: 0, carry }; }
    return { value: 0, carry: 0 };
  }
  if (type === 2){ // ASR
    if (amount < 32){ carry = (v >>> (amount-1)) & 1;
      return { value: u32(BigInt(v|0) >> BigInt(amount)), carry }; }
    carry = (v>>>31)&1; return { value: (v>>>31)?0xFFFFFFFF:0, carry };
  }
  // ROR
  const rot = amount & 31;
  if (rot === 0){ carry = (v>>>31)&1; return { value: v, carry }; }
  carry = (v >>> (rot-1)) & 1;
  return { value: u32((BigInt(v) >> BigInt(rot)) | (BigInt(v) << BigInt(32-rot))), carry };
}

function condHold(cond, cpsr){
  const n=(cpsr>>>31)&1, z=(cpsr>>>30)&1, c=(cpsr>>>29)&1, v=(cpsr>>>28)&1;
  switch(cond){
    case 0x0: return !!z;
    case 0x1: return !z;
    case 0x2: return !!c;
    case 0x3: return !c;
    case 0x4: return !!n;
    case 0x5: return !n;
    case 0x6: return !!v;
    case 0x7: return !v;
    case 0x8: return !!c && !z;
    case 0x9: return !c || !!z;
    case 0xA: return n===v;
    case 0xB: return n!==v;
    case 0xC: return !z && n===v;
    case 0xD: return !!z || n!==v;
    default: return true;
  }
}

function setNZ(cpsr, res){
  res = u32(res);
  cpsr = (cpsr & ~0xC0000000)>>>0;
  if (res & 0x80000000) cpsr |= 0x80000000;
  if (res === 0) cpsr |= 0x40000000;
  return cpsr>>>0;
}
function setBit(cpsr, bit, val){
  if (val) return (cpsr | bit)>>>0;
  return (cpsr & ~bit)>>>0;
}

// Evalúa data-processing. state: {R:[16], CPSR}. Devuelve nueva state.
function evalDP(instr, state){
  const R = state.R.map(u32);
  let cpsr = state.CPSR>>>0;
  const cIn = (cpsr>>>29)&1;
  const opcode=(instr>>>21)&0xF, S=(instr>>>20)&1;
  const rn=(instr>>>16)&0xF, rd=(instr>>>12)&0xF;

  // operand2
  let op2, cOut;
  if (instr & (1<<25)){
    const rot=(instr>>>8)&0xF, imm=instr&0xFF;
    const s=(rot*2)&31;
    op2 = s ? u32((imm>>>s)|(imm<<(32-s))) : imm;
    cOut = (rot!==0) ? ((op2>>>31)&1) : cIn;
  } else {
    const rm=instr&0xF, type=(instr>>>5)&3, regshift=(instr>>>4)&1;
    const amount = regshift ? (R[(instr>>>8)&0xF]&0xFF) : ((instr>>>7)&0x1F);
    // Desplazamiento POR REGISTRO con amount 0: sin desplazamiento, C intacta
    // (ARM7TDMI TRM; distinto del inmediato, donde LSR#0 == LSR#32).
    if (regshift && amount === 0){ op2 = u32(R[rm]); cOut = cIn; }
    else { const sh = shifter(R[rm], type, amount, cIn); op2 = sh.value; cOut = sh.carry; }
  }
  const a = R[rn];
  const isTest = (opcode>=8 && opcode<=11);
  let result=0;
  let r64=0n;
  const A=BigInt(a), B=BigInt(op2);

  if (opcode===0x0) result=u32(A&B);
  else if (opcode===0x1) result=u32(A^B);
  else if (opcode===0x2){ r64=(A-B)&M32; result=u32(r64); }
  else if (opcode===0x3){ r64=(B-A)&M32; result=u32(r64); }
  else if (opcode===0x4){ r64=(A+B)&M32; result=u32(r64); }
  else if (opcode===0x5){ r64=(A+B+BigInt(cIn))&M32; result=u32(r64); }
  else if (opcode===0x6){ r64=(A-B-BigInt(1-cIn))&M32; result=u32(r64); }
  else if (opcode===0x7){ r64=(B-A-BigInt(1-cIn))&M32; result=u32(r64); }
  else if (opcode===0x8) result=u32(A&B);
  else if (opcode===0x9) result=u32(A^B);
  else if (opcode===0xA){ r64=(A-B)&M32; result=u32(r64); }
  else if (opcode===0xB){ r64=(A+B)&M32; result=u32(r64); }
  else if (opcode===0xC) result=u32(A|B);
  else if (opcode===0xD) result=u32(B);
  else if (opcode===0xE) result=u32(A&~B);
  else if (opcode===0xF) result=u32(~B);

  // flags
  const arithAdd = (opcode===0x4||opcode===0x5||opcode===0xB);
  const arithSub = (opcode===0x2||opcode===0x3||opcode===0x6||opcode===0x7||opcode===0xA);
  const wantFlags = S || isTest;
  if (wantFlags){
    cpsr = setNZ(cpsr, result);
    if (arithAdd || arithSub){
      // carry / overflow
      let carry, ov;
      if (arithAdd){
        const full = (opcode===0x5)?(A+B+BigInt(cIn)):(A+B);
        carry = (full > M32) ? 1 : 0;
        ov = ((~(a^op2)) & (a^result))>>>31 & 1;
      } else {
        // minuendo es op2 para RSB(3) y RSC(7); es a para SUB(2)/SBC(6)/CMP(10).
        // V = (minuendo ^ subtrahendo) & (minuendo ^ resultado)
        const swap = (opcode===0x3 || opcode===0x7);
        const a2 = swap ? op2 : a;   // minuendo
        const b2 = swap ? a : op2;   // subtrahendo
        let sub;
        if (opcode===0x6) sub = BigInt(a) - BigInt(op2) - BigInt(1-cIn);
        else if (opcode===0x7) sub = BigInt(op2) - BigInt(a) - BigInt(1-cIn);
        else if (opcode===0x3) sub = BigInt(op2) - BigInt(a);
        else sub = BigInt(a) - BigInt(op2);
        // borrow: negativo => borrow
        carry = (sub >= 0n) ? 1 : 0;
        ov = (((a2^b2)&(a2^result))>>>31)&1;
      }
      cpsr = setBit(cpsr, 0x20000000, carry);
      cpsr = setBit(cpsr, 0x10000000, ov);
    } else {
      // lógicas: C = shifter carry
      cpsr = setBit(cpsr, 0x20000000, cOut);
    }
  }
  if (!isTest) R[rd]=u32(result);
  return { R, CPSR: cpsr>>>0 };
}

// ---------------------------------------------------------------------------
// Modelo de memoria (para la familia load/store). Memoria plana de MEMSZ bytes,
// direccionada por offset (se enmascara a MEMSZ-1, potencia de dos), little-endian.
// El mismo modelo se reproduce en el harness C (gba_rw/ww/rb/wb + MEM[]).
// ---------------------------------------------------------------------------
const MEMSZ = 0x2000;                 // 8 KiB, potencia de dos
const MEMMASK = MEMSZ - 1;

function memRead(mem, a, size){
  let v = 0;
  for (let i = 0; i < size; i++) v |= mem[(a + i) & MEMMASK] << (8 * i);
  return v >>> 0;
}
function memWrite(mem, a, size, val){
  for (let i = 0; i < size; i++) mem[(a + i) & MEMMASK] = (val >>> (8 * i)) & 0xff;
}

// PRNG xorshift idéntico al del harness C (seed_mem). Rellena la memoria inicial.
function seedMem(seed, sz){
  let s = seed >>> 0;
  const m = new Uint8Array(sz);
  for (let i = 0; i < sz; i++){
    s ^= s << 13; s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5;  s >>>= 0;
    m[i] = s & 0xff;
  }
  return m;
}

// Hash FNV-1a de 64 bits del contenido de memoria (compara estado de memoria).
function hashMem(mem){
  let h = 0xcbf29ce484222325n;
  const P = 0x100000001b3n;
  const M64 = 0xFFFFFFFFFFFFFFFFn;
  for (let i = 0; i < mem.length; i++){
    h ^= BigInt(mem[i]);
    h = (h * P) & M64;
  }
  return h.toString(16).padStart(16, "0");
}

// Evalúa memoria: SWP/SWPB y LDR/STR/LDRB/STRB de desplazamiento INMEDIATO (I=0).
// Devuelve {R, CPSR, mem} o null si la instrucción queda fuera de este alcance
// (offset por registro, PC como base/destino, etc.).
function evalMEM(instr, state, mem){
  const cond = (instr >>> 28) & 0xF;
  if (!condHold(cond, state.CPSR))
    return { R: state.R.map(u32), CPSR: state.CPSR >>> 0, mem };

  // SWP / SWPB  (bits 27-23=00010, bit20=0, bits 11-4=00001001)
  if ((instr & 0x0fb00ff0) === 0x01000090){
    const B = (instr >>> 22) & 1, rn = (instr >>> 16) & 0xF, rd = (instr >>> 12) & 0xF, rm = instr & 0xF;
    if (rd === 15) return null;
    const R = state.R.map(u32);
    const a = R[rn] >>> 0, size = B ? 1 : 4;
    const tmp = memRead(mem, a, size);      // carga
    memWrite(mem, a, size, R[rm]);          // almacena
    R[rd] = tmp >>> 0;
    return { R, CPSR: state.CPSR >>> 0, mem };
  }

  // Single data transfer LDR/STR (bits 27-26=01)
  if ((instr & 0x0c000000) === 0x04000000){
    const I = (instr >>> 25) & 1, P = (instr >>> 24) & 1, U = (instr >>> 23) & 1;
    const B = (instr >>> 22) & 1, W = (instr >>> 21) & 1, L = (instr >>> 20) & 1;
    const rn = (instr >>> 16) & 0xF, rd = (instr >>> 12) & 0xF;
    if (rn === 15 || rd === 15) return null; // PC como base/destino: fuera de alcance
    const R = state.R.map(u32);
    let off;
    if (I){
      // offset por registro: barrel shifter (amount bits11-7, type bits6-5, bit4=0)
      const rm = instr & 0xF, type = (instr >>> 5) & 3, amount = (instr >>> 7) & 0x1F;
      const cIn = (state.CPSR >>> 29) & 1;
      off = shifter(R[rm], type, amount, cIn).value;
    } else {
      off = instr & 0xfff;
    }
    const base = R[rn] >>> 0;
    const delta = U ? off : -off;
    const addr = (P ? (base + delta) : base) >>> 0;
    const size = B ? 1 : 4;
    if (L) R[rd] = memRead(mem, addr, size) >>> 0;
    else   memWrite(mem, addr, size, R[rd]);
    if (W || !P) R[rn] = (base + delta) >>> 0;   // writeback (post-index siempre)
    return { R, CPSR: state.CPSR >>> 0, mem };
  }

  // Media palabra / byte con signo: LDRH/STRH (SH=01), LDRSB (SH=10), LDRSH (SH=11)
  if ((instr & 0x0E000090) === 0x00000090 && ((instr >> 5) & 3) !== 0){
    const P = (instr >>> 24) & 1, U = (instr >>> 23) & 1, I = (instr >>> 22) & 1;
    const W = (instr >>> 21) & 1, L = (instr >>> 20) & 1;
    const rn = (instr >>> 16) & 0xF, rd = (instr >>> 12) & 0xF;
    const SH = (instr >>> 5) & 3;
    if (rn === 15 || rd === 15) return null;
    if (!L && SH !== 1) return null;   // SH=10/11 con L=0 no existen en ARM7TDMI
    const R = state.R.map(u32);
    const off = I ? (R[instr & 0xF] >>> 0)
                  : ((((instr >>> 8) & 0xF) << 4) | (instr & 0xF));
    const base = R[rn] >>> 0;
    const delta = U ? off : -off;
    const addr = (P ? (base + delta) : base) >>> 0;
    if (L){
      if (SH === 1)     R[rd] = memRead(mem, addr, 2) >>> 0;                    // LDRH zero-ext
      else if (SH === 2){ const b = memRead(mem, addr, 1) & 0xFF;                 // LDRSB
                          R[rd] = (b & 0x80) ? (0xFFFFFF00 | b) : b; }
      else { const h = memRead(mem, addr, 2) & 0xFFFF;                            // LDRSH
             R[rd] = (h & 0x8000) ? (0xFFFF0000 | h) : h; }
    } else {
      memWrite(mem, addr, 2, R[rd] & 0xFFFF);            // STRH (baja 16 bits)
    }
    if (W || !P) R[rn] = (base + delta) >>> 0;
    return { R, CPSR: state.CPSR >>> 0, mem };
  }

  // LDM / STM — transferencia múltiple. Registros en orden ascendente (R0 →
  // dirección más baja). Modos IA(P0U1)/IB(P1U1)/DA(P0U0)/DB(P1U0).
  // Excluido: lista vacía, R15 en la lista, bit S (banco usuario/excepción) y
  // rn en la lista (writeback no predecible en hardware) — todo fuera de alcance.
  if ((instr & 0x0e000000) === 0x08000000){
    const P=(instr>>>24)&1, U=(instr>>>23)&1, S=(instr>>>22)&1, W=(instr>>>21)&1, L=(instr>>>20)&1;
    const rn=(instr>>>16)&0xf;
    const regs=[];
    for (let i=0;i<15;i++) if (instr & (1<<i)) regs.push(i); // sin R15
    const n=regs.length;
    if (n===0) return null;
    if (S) return null;
    if (regs.indexOf(rn) !== -1) return null;   // base en la lista: no modelada
    const R=state.R.map(u32);
    const tb=R[rn]>>>0;
    let lowBase, writeback;
    if (U){ lowBase = P ? (tb+4)>>>0 : tb>>>0; writeback=(tb+4*n)>>>0; }
    else  { lowBase = P ? (tb-4*n)>>>0 : (tb-4*n+4)>>>0; writeback=(tb-4*n)>>>0; }
    regs.forEach((r, idx)=>{
      const ea=(lowBase + 4*idx)>>>0;
      if (L) R[r]=memRead(mem, ea, 4)>>>0;
      else   memWrite(mem, ea, 4, R[r]);
    });
    if (W) R[rn]=writeback>>>0;
    return { R, CPSR: state.CPSR >>> 0, mem };
  }
  return null;
}

// Contar ceros a la izquierda (CLZ)
function clz(v){
  v = u32(v);
  if (v === 0) return 32;
  let n = 0;
  while (!(v & 0x80000000)){ v = (v << 1) >>> 0; n++; }
  return n;
}

// Evalúa una instrucción ARM de 32 bits completa (solo las familias probadas).
// `addr` es la dirección de la instrucción (para calcular el destino de B/BL).
// Devuelve {R, CPSR} nuevo. Para instrucciones no soportadas devuelve null.
function evalARM(instr, state, addr){
  addr = (addr === undefined ? 0x08000000 : addr) >>> 0;
  const cond=(instr>>>28)&0xF;
  if (!condHold(cond, state.CPSR)) return { R: state.R.map(u32), CPSR: state.CPSR>>>0 };

  // BX Rm — cambia de estado ARM/Thumb; aquí solo observamos R[15] (& ~1)
  if ((instr & 0x0ffffff0) === 0x012fff10){
    const rm = instr & 0xF;
    const R = state.R.map(u32);
    R[15] = (R[rm] & 0xFFFFFFFE) >>> 0;
    return { R, CPSR: state.CPSR>>>0 };
  }

  // CLZ Rd, Rm
  if ((instr & 0x0fbf0fff) === 0x010f0000){
    const rd = (instr >>> 12) & 0xF, rm = instr & 0xF;
    const R = state.R.map(u32);
    R[rd] = clz(R[rm]) >>> 0;
    return { R, CPSR: state.CPSR>>>0 };
  }

  // B / BL — bits 27-25 = 101. Destino = addr + 8 + signext(imm24)*4.
  if ((instr & 0x0e000000) === 0x0a000000){
    const L = (instr >>> 24) & 1;
    let imm24 = instr & 0x00ffffff;
    if (imm24 & 0x800000) imm24 -= 0x1000000;   // sign-extend 24 -> número con signo
    const R = state.R.map(u32);
    if (L) R[14] = (addr + 4) >>> 0;             // BL: LR = addr+4
    R[15] = (addr + 8 + imm24 * 4) >>> 0;
    return { R, CPSR: state.CPSR>>>0 };
  }

  // data-processing (y multiply / multiply-long)
  if ((instr & 0x0c000000) === 0x00000000){
    // MUL/MLA: bits 27-22 = 000000 y bits 7-4 = 1001 (máscara hardware 0x0FC000F0)
    if ((instr & 0x0FC000F0) === 0x00000090){
      const A=(instr>>>21)&1;
      const rd=(instr>>>16)&0xF, rn=(instr>>>12)&0xF, rs=(instr>>>8)&0xF, rm=instr&0xF;
      const R=state.R.map(u32);
      let r = Math.imul(R[rm], R[rs])>>>0;
      if (A) r = (r + R[rn])>>>0;
      R[rd]=r;
      return { R, CPSR: state.CPSR>>>0 };
    }
    // SMULL/UMULL/SMLAL/UMLAL: bits 27-23 = 00001 y bits 7-4 = 1001 (0x0F8000F0)
    if ((instr & 0x0F8000F0) === 0x00800090){
      const U=(instr>>>22)&1, A=(instr>>>21)&1;
      const rdHi=(instr>>>16)&0xF, rdLo=(instr>>>12)&0xF, rs=(instr>>>8)&0xF, rm=instr&0xF;
      const R=state.R.map(u32);
      let prod;
      if (U) prod = BigInt(R[rm]) * BigInt(R[rs]);
      else   prod = BigInt(R[rm]|0) * BigInt(R[rs]|0); // signed
      if (prod < 0n) prod = (prod + (1n<<64n));        // a unsigned 64
      if (A){
        const acc = (BigInt(R[rdHi])<<32n) | BigInt(R[rdLo]);
        prod = (prod + acc) & 0xFFFFFFFFFFFFFFFFn;
      }
      R[rdLo]=u32(prod & 0xFFFFFFFFn);
      R[rdHi]=u32(prod >> 32n);
      return { R, CPSR: state.CPSR>>>0 };
    }
    return evalDP(instr, state);
  }
  return null; // load/store, branch, etc. — fuera del alcance de este modelo
}

// ---------------------------------------------------------------------------
// Modelo Thumb (ARMv4T / ARM7TDMI) — golden model INDEPENDIENTE del traductor.
// Codificaciones THUMB.1–THUMB.19 de GBATEK; PC = addr + 4 al ejecutar.
// Devuelve {R, CPSR, mem} o null si la codificación no está definida/soportada.
// `nextHalf`: segundo halfword (solo BL).
// ---------------------------------------------------------------------------
function evalThumb(half, addr, state, mem, nextHalf){
  const h = (half >>> 0) & 0xffff;
  addr = (addr >>> 0);
  const T = (addr + 4) >>> 0;                      // valor de PC en Thumb
  const R = state.R.map(u32);
  let cpsr = state.CPSR >>> 0;
  const cIn = (cpsr >>> 29) & 1;

  // Helpers de flags sobre copia local
  const nz = (res) => { cpsr = setNZ(cpsr, res); };
  const bit = (b, v) => { cpsr = setBit(cpsr, b, v); };
  const logic = (res, cout) => { nz(res); bit(0x20000000, cout); };
  function arithAdd(a, b, cin){
    const full = BigInt(a >>> 0) + BigInt(b >>> 0) + BigInt(cin);
    const res = u32(full);
    nz(res);
    bit(0x20000000, full > M32 ? 1 : 0);
    bit(0x10000000, ((~(a ^ b)) & (a ^ res)) >>> 31 & 1);
    return res;
  }
  function arithSub(a, b, borrowIn){   // a - b - (borrowIn?1:0)
    const full = BigInt(a >>> 0) - BigInt(b >>> 0) - BigInt(borrowIn);
    const res = u32(full);
    nz(res);
    bit(0x20000000, full >= 0n ? 1 : 0);
    bit(0x10000000, ((a ^ b) & (a ^ res)) >>> 31 & 1);
    return res;
  }

  // THUMB.1 move shifted register
  if ((h & 0xE000) === 0x0000){
    const op = (h >>> 11) & 3;
    if (op < 3){
      const imm = (h >>> 6) & 0x1f, rm = (h >>> 3) & 7, rd = h & 7;
      // LSL#0: C preservada; LSR#0/ASR#0: equivalente a #32 (reglas ARM idénticas)
      const sh = shifter(R[rm], op, imm, cIn);
      R[rd] = sh.value;
      if (imm !== 0 || op !== 0) logic(sh.value, sh.carry);
      else { nz(sh.value); }                        // LSL#0: N,Z; C intacta
      return { R, CPSR: cpsr >>> 0, mem };
    }
  }
  // THUMB.2 add/subtract
  if ((h & 0xF800) === 0x1800){
    const op = (h >>> 9) & 3, f = (h >>> 6) & 7, rs = (h >>> 3) & 7, rd = h & 7;
    const src = op < 2 ? R[f] : f;
    if (op === 0 || op === 2) R[rd] = arithAdd(R[rs], src, 0);
    else                      R[rd] = arithSub(R[rs], src, 0);
    return { R, CPSR: cpsr >>> 0, mem };
  }
  // THUMB.3 mov/cmp/add/sub inmediato
  if ((h & 0xE000) === 0x2000){
    const op = (h >>> 11) & 3, rd = (h >>> 8) & 7, imm = h & 0xff;
    if (op === 0){ R[rd] = imm; nz(imm); }                      // MOV: N,Z (C,V intactas)
    else if (op === 1){ arithSub(R[rd], imm, 0); }              // CMP
    else if (op === 2){ R[rd] = arithAdd(R[rd], imm, 0); }      // ADD
    else { R[rd] = arithSub(R[rd], imm, 0); }                  // SUB
    return { R, CPSR: cpsr >>> 0, mem };
  }
  // THUMB.4 ALU ops
  if ((h & 0xFC00) === 0x4000){
    const op = (h >>> 6) & 0xf, rs = (h >>> 3) & 7, rd = h & 7;
    const a = R[rd], b = R[rs];
    switch (op){
      case 0x0: R[rd] = u32(a & b); logic(R[rd], cIn); break;                 // AND
      case 0x1: R[rd] = u32(a ^ b); logic(R[rd], cIn); break;                 // EOR
      case 0x2: case 0x3: case 0x4: case 0x7: {                                // LSL/LSR/ASR/ROR reg
        const amt = b & 0xff;
        if (amt === 0){ R[rd] = a; logic(a, cIn); break; }                     // amount 0: C intacta (GBATEK THUMB.4)
        const sh = shifter(a, op === 7 ? 3 : op - 2, amt, cIn);
        R[rd] = sh.value; logic(sh.value, sh.carry); break; }
      case 0x5: R[rd] = arithAdd(a, b, cIn); break;                            // ADC
      case 0x6: R[rd] = arithSub(a, b, 1 - cIn); break;                        // SBC
      case 0x8: logic(u32(a & b), cIn); break;                                 // TST
      case 0x9: R[rd] = arithSub(0, b, 0); break;                              // NEG
      case 0xA: arithSub(a, b, 0); break;                                      // CMP
      case 0xB: arithAdd(a, b, 0); break;                                      // CMN
      case 0xC: R[rd] = u32(a | b); logic(R[rd], cIn); break;                  // ORR
      case 0xD: R[rd] = u32(Math.imul(a, b)); nz(R[rd]); break;                // MUL (C: indefinida en v4; la preservamos)
      case 0xE: R[rd] = u32(a & ~b); logic(R[rd], cIn); break;                 // BIC
      case 0xF: R[rd] = u32(~b); logic(R[rd], cIn); break;                     // MVN
    }
    return { R, CPSR: cpsr >>> 0, mem };
  }
  // THUMB.5 hi registers / BX
  if ((h & 0xFC00) === 0x4400){
    const op = (h >>> 8) & 3, H1 = (h >>> 7) & 1, H2 = (h >>> 6) & 1;
    const rm = (H2 << 3) | ((h >>> 3) & 7), rd = (H1 << 3) | (h & 7);
    const rv = rm === 15 ? T : R[rm];
    const dv = rd === 15 ? T : R[rd];
    if (op === 0){ const s = u32(BigInt(dv) + BigInt(rv)); if (rd === 15){ R[15] = s & ~1; } else R[rd] = s; }
    else if (op === 1){ arithSub(dv, rv, 0); }
    else if (op === 2){ if (rd === 15) R[15] = rv & ~1; else R[rd] = rv; }
    else if (op === 3 && H1 === 0){                                          // BX
      cpsr = (cpsr & ~0x20) | ((R[rm] & 1) ? 0x20 : 0);
      R[15] = R[rm] & ~1;
    } else return null;                                                       // BLX reg: no es v4T
    return { R, CPSR: cpsr >>> 0, mem };
  }
  // THUMB.6 LDR PC-relativo (offset ×4; PC = (addr+4) & ~2)
  if ((h & 0xF800) === 0x4800){
    const rd = (h >>> 8) & 7, ea = ((T & ~2) + ((h & 0xff) << 2)) >>> 0;
    R[rd] = memRead(mem, ea, 4);
    return { R, CPSR: cpsr >>> 0, mem };
  }
  // THUMB.7/.8 offset por registro
  if ((h & 0xF000) === 0x5000){
    const ro = (h >>> 6) & 7, rb = (h >>> 3) & 7, rd = h & 7;
    const raw = (R[rb] + R[ro]) >>> 0;
    if (((h >>> 9) & 1) === 0){
      const a = (raw & ~3) >>> 0;
      switch ((h >>> 10) & 3){
        case 0: memWrite(mem, a, 4, R[rd]); break;
        case 1: memWrite(mem, raw, 1, R[rd] & 0xff); break;
        case 2: R[rd] = memRead(mem, a, 4); break;
        case 3: R[rd] = memRead(mem, raw, 1); break;
      }
    } else {
      const a = (raw & ~1) >>> 0;
      switch ((h >>> 10) & 3){
        case 0: memWrite(mem, a, 2, R[rd] & 0xffff); break;
        case 1: { const v = memRead(mem, raw, 1) & 0xff; R[rd] = (v & 0x80) ? (0xFFFFFF00 | v) : v; break; }
        case 2: R[rd] = memRead(mem, a, 2); break;
        case 3: { const v = memRead(mem, a, 2) & 0xffff; R[rd] = (v & 0x8000) ? (0xFFFF0000 | v) : v; break; }
      }
    }
    return { R, CPSR: cpsr >>> 0, mem };
  }
  // THUMB.9 word/byte offset inmediato
  if ((h & 0xE000) === 0x6000){
    const op = (h >>> 11) & 3, imm = (h >>> 6) & 0x1f, rb = (h >>> 3) & 7, rd = h & 7;
    if (op === 0){ memWrite(mem, (R[rb] + imm * 4) & ~3, 4, R[rd]); }
    else if (op === 1){ R[rd] = memRead(mem, (R[rb] + imm * 4) & ~3, 4); }
    else if (op === 2){ memWrite(mem, (R[rb] + imm) >>> 0, 1, R[rd] & 0xff); }
    else { R[rd] = memRead(mem, (R[rb] + imm) >>> 0, 1); }
    return { R, CPSR: cpsr >>> 0, mem };
  }
  // THUMB.10 halfword inmediato
  if ((h & 0xF000) === 0x8000){
    const L = (h >>> 11) & 1, imm = ((h >>> 6) & 0x1f) << 1, rb = (h >>> 3) & 7, rd = h & 7;
    const a = (R[rb] + imm) & ~1;
    if (L) R[rd] = memRead(mem, a, 2); else memWrite(mem, a, 2, R[rd] & 0xffff);
    return { R, CPSR: cpsr >>> 0, mem };
  }
  // THUMB.11 SP-relativo
  if ((h & 0xF000) === 0x9000){
    const L = (h >>> 11) & 1, rd = (h >>> 8) & 7, imm = (h & 0xff) << 2;
    const a = (R[13] + imm) & ~3;
    if (L) R[rd] = memRead(mem, a, 4); else memWrite(mem, a, 4, R[rd]);
    return { R, CPSR: cpsr >>> 0, mem };
  }
  // THUMB.12 ADR (sin flags)
  if ((h & 0xF000) === 0xA000){
    const sel = (h >>> 11) & 1, rd = (h >>> 8) & 7, imm = (h & 0xff) << 2;
    R[rd] = (sel ? (R[13] + imm) : (T + imm)) & ~3;
    return { R, CPSR: cpsr >>> 0, mem };
  }
  // THUMB.13 ajuste de SP (sin flags)
  if ((h & 0xFF00) === 0xB000){
    const sign = (h >>> 7) & 1, imm = (h & 0x7f) << 2;
    R[13] = (sign ? R[13] - imm : R[13] + imm) & ~3;
    return { R, CPSR: cpsr >>> 0, mem };
  }
  // THUMB.14 PUSH/POP
  if ((h & 0xF600) === 0xB400){
    const L = (h >>> 11) & 1, pcr = (h >>> 8) & 1, list = h & 0xff;
    const regs = [];
    for (let i = 0; i < 8; i++) if (list & (1 << i)) regs.push(i);
    const total = regs.length + (pcr ? 1 : 0);
    if (L === 0){
      // PUSH (STMDB): registro de número más bajo → dirección más baja; LR al final (arriba)
      const ns = (R[13] - 4 * total) >>> 0;
      let k = 0;
      for (const r of regs){ memWrite(mem, (ns + 4 * k) & ~3, 4, R[r]); k++; }
      if (pcr) memWrite(mem, (ns + 4 * k) & ~3, 4, R[14]);
      R[13] = ns >>> 0;
    } else {
      const sp = R[13] >>> 0;
      regs.forEach((r, k) => { R[r] = memRead(mem, (sp + 4 * k) & ~3, 4); });
      if (pcr){
        const val = memRead(mem, (sp + 4 * regs.length) & ~3, 4);
        R[15] = val & ~1;
        cpsr = (cpsr & ~0x20) | ((val & 1) ? 0x20 : 0);   // v4T: bit0 de PC → T
      }
      R[13] = (sp + 4 * total) & ~3;
    }
    return { R, CPSR: cpsr >>> 0, mem };
  }
  // THUMB.15 LDM/STM IA
  if ((h & 0xF000) === 0xC000){
    const L = (h >>> 11) & 1, rb = (h >>> 8) & 7, list = h & 0xff;
    if (list === 0) return null;                 // lista vacía: fuera de alcance
    if (list & (1 << rb)) return null;           // base en la lista: no modelada (quirk v4T)
    let b = R[rb], k = 0, n = 0;
    for (let i = 0; i < 8; i++) if (list & (1 << i)) n++;
    for (let i = 0; i < 8; i++) if (list & (1 << i)){
      const a = (b + 4 * k) & ~3;
      if (L) R[i] = memRead(mem, a, 4); else memWrite(mem, a, 4, R[i]);
      k++;
    }
    R[rb] = (b + 4 * n) & ~3;
    return { R, CPSR: cpsr >>> 0, mem };
  }
  // THUMB.17 SWI
  if ((h & 0xFF00) === 0xDF00){
    return { R, CPSR: cpsr >>> 0, mem };         // handler no modelado (placeholder runtime)
  }
  // THUMB.16 B{cond}
  if ((h & 0xF000) === 0xD000){
    const cond = (h >>> 8) & 0xf;
    if (cond >= 0xe) return null;
    if (!condHold(cond, cpsr)) return { R, CPSR: cpsr >>> 0, mem };
    const off = (((h & 0xff) ^ 0x80) - 0x80) << 1;
    R[15] = (T + off) & ~1;
    return { R, CPSR: cpsr >>> 0, mem };
  }
  // THUMB.18 B
  if ((h & 0xF800) === 0xE000){
    const imm = h & 0x7ff;
    const off = (((imm ^ 0x400) - 0x400)) << 1;
    R[15] = (T + off) & ~1;
    return { R, CPSR: cpsr >>> 0, mem };
  }
  // THUMB.19 BL (par)
  if ((h & 0xF800) === 0xF000){
    if (nextHalf === undefined || nextHalf === null) return null;
    const lo = nextHalf & 0xffff;
    if ((lo & 0xF800) !== 0xF800) return null;   // 11101 (BLX inm) no es v4T
    const hi11 = h & 0x7ff;
    const off = ((hi11 ^ 0x400) - 0x400) * 0x1000 + (lo & 0x7ff) * 2;
    R[14] = (T | 1) >>> 0;
    R[15] = (T + off) & ~1;
    return { R, CPSR: cpsr >>> 0, mem };
  }
  return null; // indefinido
}

module.exports = {
  evalARM, evalDP, evalMEM, evalThumb, condHold, shifter, u32,
  hashMem, seedMem, MEMSZ,
};
