#!/usr/bin/env node
/*
 * arm.js — Núcleo del desensamblador y transpilador ARM7TDMI → C.
 *
 * Funciones puras, importables por recompiler.js y por las pruebas.
 * Cada instrucción ARM de 32 bits se traduce a C real que accede al runtime.
 */

"use strict";

// Condiciones ARM: índice 0..15
const CONDS = ["EQ","NE","CS","CC","MI","PL","VS","VC","HI","LS","GE","LT","GT","LE","","" ];
function condName(c) { return CONDS[c]; }

// Traduce un desplazamiento de operand2 (registro con shift) a C
function helperARM(instr) {
  const rm = instr & 0xf;
  const st = (instr >> 5) & 3;
  const imm = (instr >> 7) & 0x1f;
  const byReg = (instr >> 4) & 1;
  if (byReg) {
    const rs = (instr >> 8) & 0xf;
    switch (st) {
      case 0: return `gba_lsl(R[${rm}], R[${rs}] & 0xFF)`;
      case 1: return `gba_lsr(R[${rm}], R[${rs}] & 0xFF)`;
      case 2: return `gba_asr(R[${rm}], R[${rs}] & 0xFF)`;
      case 3: return `gba_ror(R[${rm}], R[${rs}] & 0xFF)`;
    }
  } else {
    switch (st) {
      case 0: return imm === 0 ? `R[${rm}]` : `gba_lsl(R[${rm}], ${imm})`;
      case 1: return imm === 0 ? `gba_lsr(R[${rm}], 32)` : `gba_lsr(R[${rm}], ${imm})`;
      case 2: return imm === 0 ? `gba_asr(R[${rm}], 32)` : `gba_asr(R[${rm}], ${imm})`;
      case 3: return imm === 0 ? `gba_ror(R[${rm}], 32)` : `gba_ror(R[${rm}], ${imm})`;
    }
  }
}

// Desensambla una instrucción ARM (texto, para comentarios/debug)
function disasmARM(instr, pc) {
  const field=(instr>>>28)&15,c=field===15?"NV":condName(field);
  if ((instr & 0x0ffffff0) === 0x012fff10) return `${c}: BX R${instr & 0xf}`;
  if ((instr & 0x0FBF0FFF) === 0x010F0000)
    return `${c}: MRS R${instr>>>12&15}, ${instr&0x00400000?"SPSR":"CPSR"}`;
  if ((instr & 0x0FB0F000) === 0x0320F000 || (instr & 0x0FB0FFF0) === 0x0120F000)
    return `${c}: MSR ${instr&0x00400000?"SPSR":"CPSR"}, ...`;
  if ((instr & 0x0FC000F0) === 0x00000090)
    return `${c}: ${instr&0x00200000?"MLA":"MUL"}${instr&0x00100000?"S":""} ...`;
  if ((instr & 0x0F8000F0) === 0x00800090)
    return `${c}: ${instr&0x00400000?"S":"U"}M${instr&0x00200000?"LAL":"ULL"}${instr&0x00100000?"S":""} ...`;
  if ((instr & 0x0fb00ff0) === 0x01000090)
    return `${c}: SWP${instr&0x00400000?"B":""} ...`;
  if ((instr & 0x0f000000) === 0x0f000000)return `${c}: SWI #${instr&0xffffff}`;
  if ((instr & 0x0e000000) === 0x08000000) {
    const L = (instr >> 20) & 1, rn = (instr >> 16) & 0xf;
    const regs = []; for (let i=0;i<16;i++) if (instr & (1<<i)) regs.push(`R${i}`);
    return `${c}: ${L?"LDM":"STM"} R${rn} {${regs.join(",")}}`;
  }
  if ((instr & 0x0c000000) === 0x04000000) {
    const B=(instr>>22)&1, L=(instr>>20)&1, rn=(instr>>16)&0xf, rd=(instr>>12)&0xf;
    return `${c}: ${L?"LDR":"STR"}${B?"B":""} R${rd}, [R${rn}, #${instr&0xfff}]`;
  }
  if ((instr & 0x0e000000) === 0x0a000000) {
    const L=(instr>>24)&1;
    // offset = imm24 << 2 (26 bits con signo); el bit de signo tras el shift
    // es 0x02000000 (bit25). El typo 0x0200000 decodificaba ~15k ramas mal.
    let o=(instr&0xffffff)<<2; if(o&0x02000000)o|=0xfc000000;
    return `${c}: ${L?"BL":"B"} 0x${((pc+8+o)>>>0).toString(16)}`;
  }
  if ((instr & 0x0e000090) === 0x00000090 && (instr&0x60)){
    const family=(instr&0x00100000)?["","LDRH","LDRSB","LDRSH"][instr>>>5&3]:((instr&0x60)===0x20?"STRH":"");
    if(family)return `${c}: ${family} ...`;
  }
  if ((instr & 0x0c000000) === 0x00000000) {
    const names=["AND","EOR","SUB","RSB","ADD","ADC","SBC","RSC","TST","TEQ","CMP","CMN","ORR","MOV","BIC","MVN"];
    const op=names[(instr>>21)&0xf];
    const test=(instr>>>21&15)>=8&&(instr>>>21&15)<=11;
    return `${c}: ${op}${!test&&(instr>>20)&1?"S":""} R${(instr>>12)&0xf}, R${(instr>>16)&0xf}, ...`;
  }
  return `${c}: .word 0x${(instr>>>0).toString(16)}`;
}

function hex32(n){ return (n >>> 0).toString(16).padStart(8, "0"); }

// Envuelve el cuerpo en la condición ARM cuando cond != AL/NV.
function withCond(instr, body) {
  const cond = (instr >> 28) & 0xf;
  if (cond === 0xe) return body;          /* AL */
  if (cond === 0xf) return `;`;           /* NV: nunca ejecuta en ARM7TDMI */
  return `if (gba_cond(0x${cond.toString(16)}, CPSR)) { ${body} }`;
}

// CDP to absent p14 remains unsupported. The detached backend may guard
// only the false-predicate path at a separately proven original ARM site.
function armPredicatedAbsentCdp(instr) {
  const cond=instr>>>28;
  return cond<14&&(instr&0x0f000f10)===0x0e000e00?cond:null;
}

// Proven sequential prefix for guarded p14 CDP. Normal decoder admission
// alone does not certify unpredictable PC operands or miscellaneous PSR forms.
function armSequentialImmediateAlu(instr) {
  if((instr>>>28)===15||(instr&0x0e000000)!==0x02000000)return false;
  const op=(instr>>>21)&15, rn=(instr>>>16)&15, rd=(instr>>>12)&15;
  if(op>=8&&op<=11)return !!(instr&0x00100000)&&rd===0&&rn<15;
  if(op===13||op===15)return rn===0&&rd<15;
  return rn<15&&rd<15;
}

// Traduce una instrucción ARM a C real (o null si es de copiado de datos).
// El cuerpo SIN condición; withCond() lo envuelve. Así la semántica queda
// centralizada en gba_ops.h (gba_dp) y las pruebas ejercitan ese mismo núcleo.
function translateARM(instr, addr) {
  // BX Rm — cambio de estado ARM/Thumb: el bit 0 de Rm pasa al flag T del
  // CPSR. Thumb alinea a media palabra; ARM alinea a palabra completa.
  if ((instr & 0x0ffffff0) === 0x012fff10) {
    const rm = instr & 0xf;
    return withCond(instr,
      `{ CPSR = (CPSR & ~CPSR_T) | ((R[${rm}] & 1u) ? CPSR_T : 0u); R[15] = R[${rm}] & ((CPSR & CPSR_T) != 0 ? ~1u : ~3u); goto gba_dispatch; }`);
  }

  // MRS / MSR (transferencia de estado PSR) — con bancos de modo implementados.
  if ((instr & 0x0FBF0FFF) === 0x010F0000) {  // MRS Rd, CPSR/SPSR
    const rd = (instr >> 12) & 0xf, spsr = (instr >> 22) & 1;
    return withCond(instr, `R[${rd}] = gba_mrs(${spsr});`);
  }
  if ((instr & 0x0FB0F000) === 0x0320F000 ||  // MSR CPSR_<fields>, #imm
      (instr & 0x0FB0FFF0) === 0x0120F000) {  // MSR CPSR_<fields>, Rm
    const fields = (instr >> 16) & 0xF;       // c=control, x=extension, s=status, f=flags
    const use_spsr = (instr >> 22) & 1;
    const I = (instr >> 25) & 1;
    const rotate = ((instr >>> 8) & 15) * 2, value = instr & 255;
    const immediate = ((value >>> rotate) | (value << ((32-rotate) & 31))) >>> 0;
    const src = I ? `0x${hex32(immediate)}` : `R[${instr & 0xf}]`;
    return withCond(instr, `gba_msr(${src}, ${fields}, ${use_spsr});`);
  }

  // MUL / MLA
  // Detección correcta por hardware: bits 27-22 = 000000 y bits 7-4 = 1001.
  // (Un AND/EOR con desplazamiento LSL de registro produce estos mismos bits y
  //  el ARM7TDMI lo decodifica como multiplicar — máscara 0x0FC000F0.)
  if ((instr & 0x0FC000F0) === 0x00000090) {
    const A = (instr >> 21) & 1, S = (instr >> 20) & 1;
    const rd = (instr >> 16) & 0xf, rn = (instr >> 12) & 0xf, rs = (instr >> 8) & 0xf, rm = instr & 0xf;
    const core = A ? `R[${rd}] = R[${rm}] * R[${rs}] + R[${rn}];` : `R[${rd}] = R[${rm}] * R[${rs}];`;
    const flags = S ? ` gba_set_nz(R[${rd}], &CPSR);` : ``;
    return withCond(instr, core + flags);
  }

  // SMULL / UMULL / SMLAL / UMLAL
  if ((instr & 0x0F8000F0) === 0x00800090) {
    const U = (instr >> 22) & 1, A = (instr >> 21) & 1, S = (instr >> 20) & 1;
    const rdHi = (instr >> 16) & 0xf, rdLo = (instr >> 12) & 0xf, rs = (instr >> 8) & 0xf, rm = instr & 0xf;
    const t = `_m${rdLo}`;
    let core;
    if (!U) {
      core = A
        ? `{ uint64_t ${t} = (uint64_t)R[${rm}] * R[${rs}] + (((uint64_t)R[${rdHi}]<<32)|R[${rdLo}]); R[${rdLo}]=(uint32_t)${t}; R[${rdHi}]=(uint32_t)(${t}>>32); }`
        : `{ uint64_t ${t} = (uint64_t)R[${rm}] * R[${rs}]; R[${rdLo}]=(uint32_t)${t}; R[${rdHi}]=(uint32_t)(${t}>>32); }`;
    } else {
      core = A
        ? `{ int64_t ${t} = (int64_t)(int32_t)R[${rm}] * (int32_t)R[${rs}] + (int64_t)(((uint64_t)R[${rdHi}]<<32)|R[${rdLo}]); R[${rdLo}]=(uint32_t)${t}; R[${rdHi}]=(uint32_t)(${t}>>32); }`
        : `{ int64_t ${t} = (int64_t)(int32_t)R[${rm}] * (int32_t)R[${rs}]; R[${rdLo}]=(uint32_t)${t}; R[${rdHi}]=(uint32_t)(${t}>>32); }`;
    }
    // S: N = bit63 del resultado (bit31 de RdHi); Z = resultado de 64 bits == 0
    // (hi|lo). Antes solo NZ desde RdHi: con RdHi==0 y RdLo!=0 se marcaba Z
    // por error (el test diferencial no cubria el caso S=1 de esta familia).
    const flags = S ? ` gba_set_nz64(R[${rdHi}], R[${rdLo}], &CPSR);` : ``;
    return withCond(instr, core + flags);
  }

  // SWP / SWPB
  if ((instr & 0x0fb00ff0) === 0x01000090) {
    const B = (instr >> 22) & 1, rn = (instr >> 16) & 0xf, rd = (instr >> 12) & 0xf, rm = instr & 0xf;
    return withCond(instr, `{ uint32_t _t = gba_r${B?"b":"w"}(R[${rn}]); gba_w${B?"b":"w"}(R[${rn}], R[${rm}]); R[${rd}] = _t; }`);
  }

  // LDM / STM — transferencia múltiple. Los registros se transfieren siempre en
  // orden ascendente de número (R0 → dirección más baja del bloque), sea cual sea
  // el modo P/U. Modos: IA(P0U1), IB(P1U1), DA(P0U0), DB(P1U0).
  // R15 en la lista: L carga PC (retorno de función: ldmfd sp!, {..., pc}) y
  // S almacena PC+12 (pipeline del ARM7TDMI: se asume que al ejecutar cada
  // instrucción R15 contiene PC actual + 8). Bit S: TODO (retorno de excepción
  // con CPSR←SPSR y bancos de registro no modelados aún).
  if ((instr & 0x0e000000) === 0x08000000) {
    const P=(instr>>24)&1, U=(instr>>23)&1, S=(instr>>22)&1, W=(instr>>21)&1, L=(instr>>20)&1;
    const rn=(instr>>16)&0xf;
    const regs = [];
    for (let i=0;i<16;i++) if (instr & (1<<i)) regs.push(i);
    const n = regs.length;
    if (n === 0) return withCond(instr, `;`);   // lista vacía: fuera de alcance
    // dirección más baja del bloque (donde va R0) y valor de writeback por modo
    const tb = `_b${rn}`;
    let lowBase, writeback;
    if (U) { lowBase = P ? `${tb} + 4` : tb; writeback = `${tb} + ${4*n}`; }
    else   { lowBase = P ? `${tb} - ${4*n}` : `${tb} - ${4*n-4}`; writeback = `${tb} - ${4*n}`; }
    const hasPC = regs[regs.length-1] === 15;  // R15 = mayor dirección → se transfiere al final
    const ldRegs = hasPC ? regs.slice(0, -1) : regs;
    const ops = [`{ uint32_t ${tb}=R[${rn}];`];
    ldRegs.forEach((r, idx) => {
      const ea = `(${lowBase} + ${4*idx})`;
      if (L) ops.push(`R[${r}] = gba_rw(${ea});`);
      else   ops.push(`gba_ww(${ea}, R[${r}]);`);
    });
    if (hasPC) {
      const eaPC = `(${lowBase} + ${4*(n-1)})`;
      // ARMv4T no hace interworking en cargas ordinarias de PC.
      // LDM^ con PC es distinto: retorna de una excepción restaurando SPSR.
      if (L) ops.push(`uint32_t _pcv = gba_rw(${eaPC}); ${W ? `R[${rn}] = ${writeback};` : ""} ${S ? "gba_exception_return(_pcv);" : "R[15] = _pcv & ~3u;"} goto gba_dispatch;`);
      else   ops.push(`gba_ww(${eaPC}, R[15] + 4u);`);                     // PC se almacena +12
    }
    if (W && !(L && hasPC)) ops.push(`R[${rn}] = ${writeback};`);
    ops.push(`}`);
    if (S && !(L && hasPC)) ops.push(`/* TODO: transferencia del banco usuario */`);
    return withCond(instr, ops.join(" "));
  }

  // LDR / STR (single data transfer)
  if ((instr & 0x0c000000) === 0x04000000) {
    const I=(instr>>25)&1, P=(instr>>24)&1, U=(instr>>23)&1, B=(instr>>22)&1, W=(instr>>21)&1, L=(instr>>20)&1;
    if (I && (instr & 0x10)) return null; // reserved register-offset space in ARMv4T
    const rn=(instr>>16)&0xf, rd=(instr>>12)&0xf;
    const sign = U ? "+" : "-";
    // Guardamos el registro base en un temporal ANTES de la operación de memoria
    // (writeback correcto aunque rd==rn). Y si el offset es por registro, lo elevamos
    // también a un temporal ANTES de la carga: si Rm==Rd, la carga pisaría Rm y el
    // writeback re-evaluaría un offset ya corrupto.
    const tb = `_b${rn}`;
    const to = `_o${rn}`;
    const ops = [`{ uint32_t ${tb}=R[${rn}];`];
    let offExpr;
    if (I) {
      // offset por registro: barrel shifter (LSL/LSR/ASR/ROR) con amount bits11-7.
      // bit4=0 en single transfer (desplazamiento por inmediato, no por registro).
      const rm = instr & 0xf, amt = (instr >> 7) & 0x1f, type = (instr >> 5) & 3;
      ops.push(`uint32_t ${to}=gba_shift_off(R[${rm}], ${type}, ${amt});`);
      offExpr = to;
    } else offExpr = `${(instr & 0xfff)}`;
    const ea   = P ? `(${tb} ${sign} ${offExpr})` : tb;   // dirección efectiva de acceso
    const wbv  = `(${tb} ${sign} ${offExpr})`;            // valor a escribir de vuelta en rn
    if (L && rd === 15) {
      // ARMv4T: una carga ordinaria de PC conserva el modo ARM.
      ops.push(`uint32_t _pc = gba_r${B?"b":"w"}(${ea});`);
      if (W || !P) ops.push(`R[${rn}] = ${wbv};`);
      ops.push(`R[15] = _pc & ~3u; goto gba_dispatch; }`);
      return withCond(instr, ops.join(" "));
    }
    if (L) ops.push(`R[${rd}] = gba_r${B?"b":"w"}(${ea});`);
    else   ops.push(`gba_w${B?"b":"w"}(${ea}, R[${rd}]${rd===15 ? " + 4u" : ""});`);
    if ((W || !P) && !(L && rn===rd)) ops.push(`R[${rn}] = ${wbv};`);      // writeback (pre con W, o post siempre)
    ops.push(`}`);
    return withCond(instr, ops.join(" "));
  }

  // Media palabra / byte con signo: LDRH/STRH (SH=01), LDRSB (SH=10), LDRSH (SH=11).
  // Encoding: bits27-25=000, bit7=1, bit4=1, SH=bits6-5. (SH=00 ⇒ espacio multiply,
  // gestionado arriba.) bit22=I: 1=inmediato, 0=registro (Rm sin desplazar).
  if ((instr & 0x0E000090) === 0x00000090 && ((instr >> 5) & 3) !== 0) {
    const P=(instr>>24)&1, U=(instr>>23)&1, I=(instr>>22)&1, W=(instr>>21)&1, L=(instr>>20)&1;
    const rn=(instr>>16)&0xf, rd=(instr>>12)&0xf;
    const SH=(instr>>5)&3;
    if(!L && SH!==1)return null; // no signed stores or later doubleword transfers on ARM7TDMI
    const sign = U ? "+" : "-";
    // Base y offset por registro elevados a temporales ANTES de la operación de
    // memoria: si Rm==Rd (o Rn==Rd con writeback) la carga pisaría el valor y el
    // writeback re-evaluaría un offset/base ya corruptos.
    const tb = `_b${rn}`;
    const to = `_o${rn}`;
    const ops = [`{ uint32_t ${tb}=R[${rn}];`];
    let offExpr;
    if (!I) { // registro, sin desplazar
      ops.push(`uint32_t ${to}=R[${instr & 0xf}];`);
      offExpr = to;
    } else offExpr = `${(((instr>>8)&0xF)<<4) | (instr&0xF)}`; // inmediato 8 bits
    const ea  = P ? `(${tb} ${sign} ${offExpr})` : tb;
    const wbv = `(${tb} ${sign} ${offExpr})`;
    if (L) {
      if (SH===1)      ops.push(`R[${rd}] = (uint32_t)gba_ldrh(${ea});`);            // LDRH (zero-ext)
      else if (SH===2) ops.push(`R[${rd}] = (uint32_t)(int32_t)(int8_t)gba_rb(${ea});`);  // LDRSB
      else             ops.push(`R[${rd}] = gba_ldrsh(${ea});`);       // LDRSH
    } else {
      ops.push(`gba_wh(${ea}, (uint16_t)R[${rd}]);`);       // STRH
    }
    if ((W || !P) && !(L && rn===rd)) ops.push(`R[${rn}] = ${wbv};`);
    ops.push(`}`);
    return withCond(instr, ops.join(" "));
  }

  // Data processing → núcleo gba_dp (centraliza semántica + flags).
  // Rd=15: la instrucción escribe PC → termina el bloque (return al
  // dispatcher). Con S=1 es además el retorno de excepción ARM (MOVS PC,Lr):
  // restaura CPSR/bancos desde SPSR vía gba_dp_exc. Las ops test (8-B) con
  // Rd=15 NO escriben PC (bandera reservada: flag inferior del operand2).
  if ((instr & 0x0c000000) === 0x00000000) {
    const opcode = (instr >> 21) & 0xf, S = (instr >> 20) & 1;
    const isTest = opcode >= 8 && opcode <= 11;
    // TST/TEQ/CMP/CMN require S. Miscellaneous encodings that do not
    // set it (including later CLZ and BLX) must not fall through to ALU.
    if(isTest&&!S || !(instr&0x02000000)&&(instr&0x90)===0x90)return null;
    const rd = (instr >> 12) & 0xf;
    if (rd === 15 && !isTest) {
      if (S) return withCond(instr, `gba_dp_exc(0x${hex32(instr)}); return;`);
      return withCond(instr, `gba_dp(0x${hex32(instr)}, &CPSR); return;`);
    }
    return withCond(instr, `gba_dp(0x${hex32(instr)}, &CPSR);`);
  }

  // SWI
  if ((instr & 0x0f000000) === 0x0f000000) {
    return withCond(instr, `gba_swi(${instr & 0xffffff}, ${addr});`);
  }

  // B / BL
  if ((instr & 0x0e000000) === 0x0a000000) {
    const L=(instr>>24)&1;
    // offset = imm24 << 2, con signo extendido desde el bit 25 del valor ya
    // desplazado (equivalente al bit 23 de imm24). Con 0x0200000 (bit 21) las
    // ramas largas hacia adelante/detrás daban target equivocado (medido:
    // 14.884 ramas de BPRE mal decodificadas en 4 MB).
    let off=(instr&0x00ffffff)<<2; if(off&0x02000000)off|=0xfc000000;
    const target=(addr+8+off)>>>0;
    if (L) return withCond(instr, `R[14] = ${(addr+4)>>>0}u; R[15] = ${target}u; goto gba_dispatch;`);
    return withCond(instr, `R[15] = ${target}u; goto gba_dispatch;`);
  }

  return null; // no es código (probablemente datos)
}

// ---------------------------------------------------------------------------
// Núcleo Thumb (ARMv4T / ARM7TDMI). Semántica de GBATEK THUMB.1–THUMB.19,
// layouts contrastados contra: tabla de decodificación de llvm (NDK),
// qemu t16.decode y las tablas de bits de GBATEK. En Thumb PC = addr + 4.
// Las operaciones de datos se traducen SINTETIZANDO la instrucción ARM
// data-processing equivalente y delegando en el núcleo gba_dp (semántica
// centralizada, mismo camino probado diferencialmente que ARM).
// ---------------------------------------------------------------------------

function tpc(addr) { return (addr + 4) >>> 0; } // valor de PC al ejecutar

// Sintetiza instrucción ARM DP: cond AL, I/operand2 en op2.
function tdp(opcode, S, rn, rd, op2) {
  return (0xE0000000 | (opcode << 21) | ((S & 1) << 20) |
          ((rn & 15) << 16) | ((rd & 15) << 12) | (op2 >>> 0)) >>> 0;
}
function timm(v) { return (1 << 25) | (v & 0xff); }                    // op2 inmediato rot=0
function treg(r) { return r & 15; }                                    // op2 registro sin desplazar
function tregshift(rs, type, rm) { return (rs << 8) | (type << 5) | (1 << 4) | (rm & 15); }
function timmshift(amt, type, rm) { return (amt << 7) | (type << 5) | (rm & 15); }
function dp(c) { return `gba_dp(0x${hex32(c)}, &CPSR);`; }

// Traduce una instrucción Thumb de 16 bits a C real. `nextHalf` es el
// siguiente halfword (necesario solo para BL, que ocupa 32 bits); puede ser
// null/undefined. Devuelve null si la codificación es de datos/no definida.
function translateThumb(half, addr, nextHalf) {
  half = half & 0xffff;
  const h = half;

  // THUMB.1 move shifted register: 000 oo iiiii sss ddd (flags N,Z,C; V sin cambio)
  if ((h & 0xE000) === 0x0000) {
    const op = (h >> 11) & 3;
    if (op < 3) {
      const imm = (h >> 6) & 0x1f, rm = (h >> 3) & 7, rd = h & 7;
      // LSL#0 = sin desplazamiento (C preservado); LSR#0/ASR#0 = #32
      // (reglas idénticas a ARM inmediato; el shifter de gba_ops las implementa)
      return dp(tdp(0xD, 1, rd, rd, timmshift(imm, op, rm)));
    }
  }

  // THUMB.2 add/subtract: 00011 oo? op bits10-9: 00 ADD rr, 01 SUB rr,
  // 10 ADD imm3, 11 SUB imm3; f=bits8-6 (Rn o imm3); rs=5-3; rd=2-0.
  if ((h & 0xF800) === 0x1800) {
    const op = (h >> 9) & 3, f = (h >> 6) & 7, rs = (h >> 3) & 7, rd = h & 7;
    if (op === 0) return dp(tdp(4, 1, f, rd, treg(rs)));          // ADD  Rd,Rs,Rn (conmuta)
    if (op === 1) return dp(tdp(2, 1, rs, rd, treg(f)));          // SUB  Rd,Rs,Rn → Rd = Rs - Rn
    if (op === 2) return dp(tdp(4, 1, rs, rd, timm(f)));          // ADD  Rd,Rs,#imm3
    return dp(tdp(2, 1, rs, rd, timm(f)));                        // SUB  Rd,Rs,#imm3
  }

  // THUMB.3 move/compare/add/subtract immediate: 001 oo rrr iiiiiiii
  if ((h & 0xE000) === 0x2000) {
    const op = (h >> 11) & 3, rd = (h >> 8) & 7, imm = h & 0xff;
    if (op === 0) return dp(tdp(0xD, 1, rd, rd, timm(imm)));      // MOV (N,Z; C,V sin cambio)
    if (op === 1) return dp(tdp(0xA, 1, rd, rd, timm(imm)));      // CMP (NZCV)
    if (op === 2) return dp(tdp(4, 1, rd, rd, timm(imm)));        // ADD
    return dp(tdp(2, 1, rd, rd, timm(imm)));                      // SUB
  }

  // THUMB.4 ALU ops: 010000 oooo sss ddd
  if ((h & 0xFC00) === 0x4000) {
    const op = (h >> 6) & 0xf, rs = (h >> 3) & 7, rd = h & 7;
    switch (op) {
      case 0x0: return dp(tdp(0x0, 1, rd, rd, treg(rs)));         // AND
      case 0x1: return dp(tdp(0x1, 1, rd, rd, treg(rs)));         // EOR
      case 0x2: return dp(tdp(0xD, 1, rd, rd, tregshift(rs, 0, rd))); // LSL por registro
      case 0x3: return dp(tdp(0xD, 1, rd, rd, tregshift(rs, 1, rd))); // LSR
      case 0x4: return dp(tdp(0xD, 1, rd, rd, tregshift(rs, 2, rd))); // ASR
      case 0x5: return dp(tdp(0x5, 1, rd, rd, treg(rs)));         // ADC
      case 0x6: return dp(tdp(0x6, 1, rd, rd, treg(rs)));         // SBC
      case 0x7: return dp(tdp(0xD, 1, rd, rd, tregshift(rs, 3, rd))); // ROR
      case 0x8: return dp(tdp(0x8, 1, rd, rd, treg(rs)));         // TST
      case 0x9: return dp(tdp(0x3, 1, rs, rd, timm(0)));          // NEG = RSB Rd,Rs,#0
      case 0xA: return dp(tdp(0xA, 1, rd, rd, treg(rs)));         // CMP
      case 0xB: return dp(tdp(0xB, 1, rd, rd, treg(rs)));         // CMN
      case 0xC: return dp(tdp(0xC, 1, rd, rd, treg(rs)));         // ORR
      case 0xD: return `R[${rd}] = R[${rd}] * R[${rs}]; gba_set_nz(R[${rd}], &CPSR);`; // MUL
      case 0xE: return dp(tdp(0xE, 1, rd, rd, treg(rs)));         // BIC
      case 0xF: return dp(tdp(0xF, 1, rd, rd, treg(rs)));         // MVN
    }
  }

  // THUMB.5 hi register ops / branch exchange: 010001 oo H1 H2 sss ddd
  if ((h & 0xFC00) === 0x4400) {
    const op = (h >> 8) & 3, H1 = (h >> 7) & 1, H2 = (h >> 6) & 1;
    const rm = (H2 << 3) | ((h >> 3) & 7), rd = (H1 << 3) | (h & 7);
    const val = (r) => r === 15 ? `${tpc(addr)}u` : `R[${r}]`;     // leer PC = $+4
    if (op === 0) {                                               // ADD (sin flags)
      if (rd === 15) return `R[15] = (${tpc(addr)}u + ${val(rm)}) & ~1u; goto gba_dispatch;`;
      return `R[${rd}] = R[${rd}] + ${val(rm)};`;
    }
    if (op === 1) {                                               // CMP (NZCV)
      const av = rd === 15 ? `${tpc(addr)}u` : `R[${rd}]`;
      const bv = rm === 15 ? `${tpc(addr)}u` : `R[${rm}]`;
      return `gba_cmpv(${av}, ${bv}, &CPSR);`;
    }
    if (op === 2) {                                               // MOV (sin flags)
      if (rd === 15) return `R[15] = ${val(rm)} & ~1u; goto gba_dispatch;`;
      if (rm === 15) return `R[${rd}] = ${tpc(addr)}u;`;
      return `R[${rd}] = R[${rm}];`;
    }
    // op 3: BX (H1=0) / BLX reg (H1=1 — ARMv5, inexistente en ARM7TDMI)
    if (H1 === 0 && (h&7)===0) {
      // Veneer Thumb → ARM del linker: BX PC lee la dirección de esta
      // instrucción + 4, no el R15 del dispatcher (inicio de bloque).
      if (rm === 15)
        return `CPSR = CPSR & ~CPSR_T; R[15] = 0x${hex32(tpc(addr)&~3)}u; goto gba_dispatch;`;
      const t = `_bx${rm}`;
      return `{ uint32_t ${t}=R[${rm}] & 1u; CPSR = (CPSR & ~CPSR_T) | (${t} ? CPSR_T : 0u); R[15] = R[${rm}] & (${t} != 0 ? ~1u : ~3u); goto gba_dispatch; }`;
    }
    return null;                                                   // BLX reg: no es v4T
  }

  // THUMB.6 load PC-relative: 01001 rrr iiiiiiii (offset ×4; PC = $+4).
  // Bug (43): GBATEK THUMB.7 — el ARM7TDMI fuerza a 0 el BIT1 del PC en esta
  // búsqueda (`PC AND 0xFFFFFFFC` en el doc; PC es par, ~2 ≡ ~3 aquí). Sin la
  // máscara, todo pool-LDR en instrucción ≡2 (mod 4) leía el literal 2 bytes
  // desplazado (medido en FireRed 0x081dd66a: el lazo KEYINPUT del «PRESS
  // START» recibía basura y nunca veía 0x9F).
  if ((h & 0xF800) === 0x4800) {
    const rd = (h >> 8) & 7, ea = ((tpc(addr) & ~2) + ((h & 0xff) << 2)) >>> 0;
    return `R[${rd}] = gba_rw(0x${hex32(ea)});`;
  }

  // THUMB.7/.8 load/store con offset por registro: 0101 ooo? b=bit9
  if ((h & 0xF000) === 0x5000) {
    const ro = (h >> 6) & 7, rb = (h >> 3) & 7, rd = h & 7;
    const base = `(R[${rb}] + R[${ro}])`;
    if (((h >> 9) & 1) === 0) {
      switch ((h >> 10) & 3) {
        // Bus handlers align ordinary memory; save SRAM uses the raw byte lane.
        case 0: return `gba_ww(${base}, R[${rd}]);`;
        case 1: return `gba_wb(${base}, (uint8_t)R[${rd}]);`;
        case 2: return `R[${rd}] = gba_rw(${base});`;
        case 3: return `R[${rd}] = (uint32_t)gba_rb(${base});`;
      }
    } else {
      switch ((h >> 10) & 3) {
        case 0: return `gba_wh(${base}, (uint16_t)R[${rd}]);`;
        case 1: return `R[${rd}] = (uint32_t)(int32_t)(int8_t)gba_rb(${base});`;   // LDSB
        case 2: return `R[${rd}] = gba_ldrh(${base});`;             // LDRH
        case 3: return `R[${rd}] = gba_ldrsh(${base});`;   // LDSH
      }
    }
  }

  // THUMB.9 load/store word/byte offset inmediato: 011 oo iiiii bbb ddd
  if ((h & 0xE000) === 0x6000) {
    const op = (h >> 11) & 3, imm = (h >> 6) & 0x1f, rb = (h >> 3) & 7, rd = h & 7;
    if (op === 0) return `gba_ww((R[${rb}] + ${imm << 2}), R[${rd}]);`;
    if (op === 1) return `R[${rd}] = gba_rw(R[${rb}] + ${imm << 2});`;
    if (op === 2) return `gba_wb((R[${rb}] + ${imm}), (uint8_t)R[${rd}]);`;
    return `R[${rd}] = (uint32_t)gba_rb((R[${rb}] + ${imm}));`;
  }

  // THUMB.10 load/store halfword inmediato: 1000 L iiiii bbb ddd
  if ((h & 0xF000) === 0x8000) {
    const L = (h >> 11) & 1, imm = ((h >> 6) & 0x1f) << 1, rb = (h >> 3) & 7, rd = h & 7;
    const ea = `(R[${rb}] + ${imm})`;
    return L ? `R[${rd}] = gba_ldrh(${ea});` : `gba_wh(${ea}, (uint16_t)R[${rd}]);`;
  }

  // THUMB.11 load/store SP-relativo: 1001 L rrr iiiiiiii
  if ((h & 0xF000) === 0x9000) {
    const L = (h >> 11) & 1, rd = (h >> 8) & 7, imm = (h & 0xff) << 2;
    const ea = `(R[13] + ${imm})`;
    return L ? `R[${rd}] = gba_rw(${ea});` : `gba_ww(${ea}, R[${rd}]);`;
  }

  // THUMB.12 get relative address (ADR): 1010 s rrr iiiiiiii — sin flags
  if ((h & 0xF000) === 0xA000) {
    const sel = (h >> 11) & 1, rd = (h >> 8) & 7, imm = (h & 0xff) << 2;
    // Only the PC operand is aligned; ordinary SP arithmetic preserves its low bits.
    return sel ? `R[${rd}] = R[13] + ${imm};` : `R[${rd}] = ${((tpc(addr) & ~3) + imm) >>> 0}u;`;
  }

  // THUMB.13 add offset to SP: 1011 0000 s iiiiiiii — sin flags
  if ((h & 0xFF00) === 0xB000) {
    const sign = (h >> 7) & 1, imm = (h & 0x7f) << 2;
    return `R[13] = R[13] ${sign ? "-" : "+"} ${imm};`;
  }

  // THUMB.14 push/pop: 1011 L 10 P list(8)
  if ((h & 0xF600) === 0xB400) {
    const L = (h >> 11) & 1, pcr = (h >> 8) & 1, list = h & 0xff;
    const n = listBitsCount(list) + (pcr ? 1 : 0);
    // On ARM7TDMI an empty list transfers PC but adjusts SP by sixteen
    // words. POP stays in Thumb; PUSH stores the architectural PC + 2.
    if (n===0) {
      if (L) return `R[15] = gba_rw(${thumbBlockBusBase(`R[13]`,1)}) & ~1u; R[13] += 64u; goto gba_dispatch;`;
      return `R[13] -= 64u; gba_ww(R[13] & ~3u, ${tpc(addr)+2}u);`;
    }
    if (L === 0) { // PUSH (STMDB): el registro de NÚMERO MÁS BAJO queda en la
                   // dirección MÁS BAJA; LR (R14) es el de número más alto.
      const total = listBitsCount(list) + (pcr ? 1 : 0);
      // The bus aligns normal word targets, but SRAM uses the raw low
      // bits to choose a byte lane for every multiple-transfer store.
      let s = `{ uint32_t _sp=R[13]; uint32_t _ns=_sp - ${4*total}u; int _i, _k=0;`;
      s += ` for (_i=0; _i<8; _i++) if (${list} & (1<<_i)) { gba_ww(_ns + 4*_k, R[_i]); _k++; }`;
      if (pcr) s += ` gba_ww(_ns + 4*_k, R[14]);`;
      s += ` R[13]=_ns; }`;
      return s;
    }
    // POP (LDMIA): en ARMv4T conserva Thumb; solo alinea PC.
    let s = `{ uint32_t _sp=R[13]; uint32_t _from=${thumbBlockBusBase("_sp",n)}; int _i, _k=0;`;
    s += ` for (_i=0; _i<8; _i++) if (${list} & (1<<_i)) { R[_i]=gba_rw(_from + 4*_k); _k++; }`;
    if (pcr) s += ` { uint32_t _pv=gba_rw(_from + ${4 * listBitsCount(list)}); R[15] = _pv & ~1u; }`;
    s += ` R[13] = _sp + ${4 * n}; }`;
    if (pcr) s += ` goto gba_dispatch;`;
    return s;
  }

  // THUMB.15 multiple load/store: 1100 L bbb list — IA, writeback siempre
  if ((h & 0xF000) === 0xC000) {
    const L = (h >> 11) & 1, rb = (h >> 8) & 7, list = h & 0xff;
    const n = listBitsCount(list);
    if(!n){
      if(L) return `R[15] = gba_rw(${thumbBlockBusBase(`R[${rb}]`,1)}) & ~1u; R[${rb}] += 64u; goto gba_dispatch;`;
      return `gba_ww(${thumbBlockBusBase(`R[${rb}]`,1)}, ${tpc(addr)+2}u); R[${rb}] += 64u;`;
    }
    let s = `{ uint32_t _b=R[${rb}]; ${L?`uint32_t _from=${thumbBlockBusBase("_b",n)}; `:""}int _i, _k=0;`;
    s += ` for (_i=0; _i<8; _i++) if (${list} & (1<<_i)) {`;
    s += L ? ` R[_i]=gba_rw(_from + 4*_k);` : ` gba_ww(_b + 4*_k, (_i==${rb} && _k!=0 ? _b+${4*n} : R[_i]));`;
    s += ` _k++; }`;
    if(!L || !(list & (1<<rb))) s += ` R[${rb}] = _b + ${4 * n};`;
    s += " }";
    return s;
  }

  // THUMB.17 software interrupt: 1101 1111 iiiiiiii
  if ((h & 0xFF00) === 0xDF00) return `gba_swi(${h & 0xff}, ${addr});`;

  // THUMB.16 branch condicional: 1101 cccc iiiiiiii (cond E indefinida)
  if ((h & 0xF000) === 0xD000) {
    const cond = (h >> 8) & 0xf;
    if (cond === 0xf || cond === 0xe) return null;                 // SWI / indefinido
    const off = sext(h & 0xff, 8) << 1;
    const tgt = (tpc(addr) + off) >>> 0;
    return `if (gba_cond(0x${cond.toString(16)}, CPSR)) { R[15] = 0x${hex32(tgt)}; goto gba_dispatch; }`;
  }

  // THUMB.18 branch incondicional: 11100 iiiiiiiiiii
  if ((h & 0xF800) === 0xE000) {
    const off = sext(h & 0x7ff, 11) << 1;
    const tgt = (tpc(addr) + off) >>> 0;
    return `R[15] = 0x${hex32(tgt)}; goto gba_dispatch;`;
  }

  // THUMB.19 BL (32 bits): 11110 immH + 11111 immL. LR = $+4|1; PC = $+4 + off.
  // ARMv4T BL suffix can be entered independently: the first half is not
  // required to be adjacent or even executed (e.g. a generated LR trampoline).
  if ((h & 0xF800) === 0xF800) {
    return `{ uint32_t _dest=R[14] + ${(h&0x7ff)*2}u; R[14]=${(addr+2)|1}u; R[15]=_dest & ~1u; goto gba_dispatch; }`;
  }
  if ((h & 0xF800) === 0xF000) {
    const immH = h & 0x7ff;
    // ARMv4T can execute each halfword separately. Adjacent halves may
    // still use the fused form, but an isolated high half only writes LR.
    if (nextHalf == null || (nextHalf & 0xF800) !== 0xF800) {
      const high = (tpc(addr) + (sext(immH, 11) << 12)) >>> 0;
      return `R[14] = 0x${hex32(high)};`;
    }
    const immL = nextHalf & 0x7ff;
    const off = ((sext(immH, 11) << 12) + (immL << 1)) | 0;
    const tgt = (tpc(addr) + off) >>> 0;
    return `R[14] = ${tpc(addr) | 1}u; R[15] = 0x${hex32(tgt & ~1)}; goto gba_dispatch;`;
  }

  return null; // indefinido / datos
}

// A proved in-window SRAM block transfer keeps the byte address. Else
// use an aligned block base; unlike LDR, do not rotate ordinary words.
function thumbBlockBusBase(base,n){
  return `(${base} >= 0x0e000000u && ${base} <= 0x${(0x0fffffff-4*(n-1)).toString(16)}u ? ${base} : (${base} & ~3u))`;
}
function sext(v, bits) { const m = 1 << (bits - 1); return ((v & (m - 1)) - (v & m)) | 0; }
function listBitsCount(x) { let c = 0; while (x) { c += x & 1; x >>= 1; } return c; }

// Desensambla una instrucción Thumb de 16 bits (texto, para comentarios/debug).
// `nextHalf` se usa solo para BL (32 bits).
function disasmThumb(half, addr, nextHalf) {
  half = half & 0xffff;
  const h = half;
  const R = (r) => r === 13 ? "SP" : r === 14 ? "LR" : r === 15 ? "PC" : "R" + r;
  const names = ["AND","EOR","LSL","LSR","ASR","ADC","SBC","ROR","TST","NEG","CMP","CMN","ORR","MUL","BIC","MVN"];
  const imm5 = (h >> 6) & 0x1f;
  if ((h & 0xE000) === 0x0000 && ((h >> 11) & 3) < 3)
    return ["LSL","LSR","ASR"][(h >> 11) & 3] + ` ${R(h & 7)}, ${R((h >> 3) & 7)}, #${imm5}`;
  if ((h & 0xF800) === 0x1800) {
    const f = (h >> 6) & 7, rs = (h >> 3) & 7, rd = h & 7, op = (h >> 9) & 3;
    return ["ADD","SUB","ADD","SUB"][op] + ` ${R(rd)}, ${R(rs)}, ` + (op >= 2 ? "#" : "") + (op >= 2 ? f : R(f));
  }
  if ((h & 0xE000) === 0x2000)
    return ["MOV","CMP","ADD","SUB"][(h >> 11) & 3] + ` ${R((h >> 8) & 7)}, #${h & 0xff}`;
  if ((h & 0xFC00) === 0x4000) {
    const op = (h >> 6) & 0xf, rs = (h >> 3) & 7, rd = h & 7;
    return names[op] + ` ${R(rd)}, ` + (op === 9 ? R(rs) : R(rs));
  }
  if ((h & 0xFC00) === 0x4400) {
    const op = (h >> 8) & 3, H1 = (h >> 7) & 1, H2 = (h >> 6) & 1;
    const rm = (H2 << 3) | ((h >> 3) & 7), rd = (H1 << 3) | (h & 7);
    if (op === 0) return `ADD ${R(rd)}, ${R(rm)}`;
    if (op === 1) return `CMP ${R(rd)}, ${R(rm)}`;
    if (op === 2) return `MOV ${R(rd)}, ${R(rm)}`;
    return (H1 ? "BLX " : "BX ") + R(rm);
  }
  if ((h & 0xF800) === 0x4800) return `LDR ${R((h >> 8) & 7)}, [PC, #${(h & 0xff) << 2}]`;
  if ((h & 0xF000) === 0x5000) {
    const w = ["STR","STRH","STRB","LDSB","LDR","LDRH","LDRB","LDSH"][(h >> 9) & 7];
    return `${w} ${R(h & 7)}, [${R((h >> 3) & 7)}, ${R((h >> 6) & 7)}]`;
  }
  if ((h & 0xE000) === 0x6000) {
    const op = (h >> 11) & 3;
    return ["STR","LDR","STRB","LDRB"][op] + ` ${R(h & 7)}, [${R((h >> 3) & 7)}, #${imm5 * (op < 2 ? 4 : 1)}]`;
  }
  if ((h & 0xF000) === 0x8000) {
    const L = (h >> 11) & 1, imm = ((h >> 6) & 0x1f) << 1;
    return ((h >> 11) & 1 ? "LDRH " : "STRH ") + `${R(h & 7)}, [${R((h >> 3) & 7)}, #${imm}]`;
  }
  if ((h & 0xF000) === 0x9000)
    return ((h >> 11) & 1 ? "LDR " : "STR ") + `${R((h >> 8) & 7)}, [SP, #${(h & 0xff) << 2}]`;
  if ((h & 0xF000) === 0xA000)
    return "ADD " + `${R((h >> 8) & 7)}, ${(h >> 11) & 1 ? "SP" : "PC"}, #${(h & 0xff) << 2}`;
  if ((h & 0xFF00) === 0xB000) {
    const sign = (h >> 7) & 1, imm = (h & 0x7f) << 2;
    return (sign ? "SUB " : "ADD ") + `SP, SP, #${imm}`;
  }
  if ((h & 0xF600) === 0xB400) {
    const L = (h >> 11) & 1, reg = (h >> 8) & 1, list = h & 0xff;
    const regs = []; for (let i = 0; i < 8; i++) if (list & (1 << i)) regs.push(R(i));
    if (reg) regs.push(L ? "PC" : "LR");
    return (L ? "POP " : "PUSH ") + `{${regs.join(",")}}`;
  }
  if ((h & 0xF000) === 0xC000) {
    const list = h & 0xff, regs = [];
    for (let i = 0; i < 8; i++) if (list & (1 << i)) regs.push(R(i));
    return ((h >> 11) & 1 ? "LDMIA " : "STMIA ") + `${R((h >> 8) & 7)}!, {${regs.join(",")}}`;
  }
  if ((h & 0xFF00) === 0xDF00) return `SWI #${h & 0xff}`;
  if ((h & 0xF000) === 0xD000) return `B${CONDS[(h >> 8) & 0xf]} 0x${((tpc(addr) + (sext(h & 0xff, 8) << 1)) >>> 0).toString(16)}`;
  if ((h & 0xF800) === 0xE000) return `B 0x${((tpc(addr) + (sext(h & 0x7ff, 11) << 1)) >>> 0).toString(16)}`;
  if ((h & 0xF800) === 0xF000 && nextHalf != null && ((nextHalf & 0xF800)) === 0xF800) {
    const off = ((sext(h & 0x7ff, 11) << 12) + ((nextHalf & 0x7ff) << 1)) | 0;
    return "BL 0x" + ((tpc(addr) + off) >>> 0).toString(16);
  }
  if ((h & 0xF800) === 0xF000) return `BL.HIGH #${sext(h & 0x7ff,11) << 12}`;
  return `.hword 0x${h.toString(16).padStart(4, "0")}`;
}

module.exports = { CONDS, condName, helperARM, disasmARM, translateARM, translateThumb, disasmThumb, tpc, listBitsCount, armPredicatedAbsentCdp, armSequentialImmediateAlu };
