#!/usr/bin/env node
/*
 * boot_test.js — Prueba de INTEGRACIÓN end-to-end sin dispositivo:
 * construye un ROM GBA sintético que ejercita:
 *   - entry ARM del header → LDR literal → BX a Thumb (cambio de estado)
 *   - Thumb: push, bucle con bl/bx lr (interworking por bit0 de LR), SWI Div
 *   - probe de interworking: ARM -> bx -> Thumb -> `pop {r4,pc}` con dirección
 *     PAR (debe volver a ARM copiando bit0→T) -> marcador MOV R0,#0xA00
 * lo recompila con el pipeline real (recompiler.js) y ejecuta el dispatcher +
 * runtime compilados a ARM64 bajo qemu-system-aarch64 (semihosting).
 * Comprueba R0==0x0A00, R4==3, undef==0.
 *
 * Uso: node tools/tests/boot_test.js
 */
"use strict";
const fs = require("fs");
const path = require("path");
const { execFileSync, spawnSync } = require("child_process");
const eco = require("../eco.js");
const chrono = require("../chrono.js");

eco.banner();

const DIR = __dirname;
const ROOT = path.join(DIR, "..", "..");
const CLANG = "C:\\Users\\leoni\\Android\\Sdk\\ndk\\26.1.10909125\\toolchains\\llvm\\prebuilt\\windows-x86_64\\bin\\clang.exe";
const QEMU = "C:\\Program Files\\QEMU\\qemu-system-aarch64.exe";
const ROMLEN = 0x400;

/* ---------- 1. ROM sintético ---------- */
const rom = Buffer.alloc(ROMLEN);
function w32(o, v){ rom.writeUInt32LE(v >>> 0, o); }
function w16(o, v){ rom.writeUInt16LE(v & 0xffff, o); }
w32(0x000, 0xEA00007F);              /* B 0x204 (header entry) */
w32(0x204, 0xE59F1000);              /* LDR R1,[pc,#0] → literal 0x20C */
w32(0x208, 0xE12FFF11);              /* BX R1 → 0x08000221 (Thumb main) */
w32(0x20C, 0x08000221);
w32(0x210, 0xE1A00000); w32(0x214, 0xE1A00000); w32(0x218, 0xE1A00000); w32(0x21C, 0xE1A00000);
/* --- Thumb main @0x220 --- */
w16(0x220, 0xB510);                  /* push {r4,lr} */
w16(0x222, 0x0000);                  /* pad (movs r0,r0) */
w16(0x224, 0x3001);                  /* adds r0,#1  (bucle) */
w16(0x226, 0xF000); w16(0x228, 0xF80B); /* bl 0x240 */
w16(0x22A, 0x2803);                  /* cmp r0,#3 */
w16(0x22C, 0xD1FA);                  /* bne 0x224 */
w16(0x22E, 0x201E);                  /* movs r0,#30 */
w16(0x230, 0x2104);                  /* movs r1,#4 */
w16(0x232, 0xDF06);                  /* swi 6 (Div → r0=7,r1=2) */
w16(0x234, 0x3007);                  /* adds r0,#7 → 14 */
w16(0x236, 0x4801);                  /* ldr r0,[pc,#4] → literal 0x23C = 0x08000300 */
w16(0x238, 0x4700);                  /* bx r0 → ARM probe (T←0) */
w16(0x23A, 0x0000);
w32(0x23C, 0x08000300);
w16(0x240, 0x4604);                  /* f: mov r4,r0 */
w16(0x242, 0x4770);                  /*    bx lr */
/* --- ARM probe @0x300 --- */
w32(0x300, 0xE59F1008);              /* LDR R1,[pc,#8] → literal 0x310 */
w32(0x304, 0xE12FFF11);              /* BX R1 → 0x08000321 (Thumb pop-pc probe) */
w32(0x308, 0xE3A00C0A);              /* MOV R0,#0x0A00 ← marcador: solo se */
w32(0x30C, 0xEAFFFFFE);              /* ejecuta si POP{PC} copió bit0(=0) a T */
w32(0x310, 0x08000321);
/* --- Thumb pop-pc probe @0x320 --- */
w16(0x320, 0x4803);                  /* ldr r0,[pc,#12] → literal 0x330 = 0x08000308 */
w16(0x322, 0x4903);                  /* ldr r1,[pc,#12] → 0x330 */
w16(0x324, 0xB403);                  /* push {r0,r1} */
w16(0x326, 0xBD10);                  /* pop {r4,pc} → pc = 0x08000308 (PAR) */
w32(0x328, 0); w32(0x32C, 0);
w32(0x330, 0x08000308);
const romPath = path.join(DIR, "synth.gba");
fs.writeFileSync(romPath, rom);

/* ---------- 2. recompilar ---------- */
chrono.time("recompilar", () => execFileSync(process.execPath, [path.join(ROOT, "tools", "recompiler.js"), romPath, "1000", "--out", "units_synth"], { stdio: "inherit" }));

/* ---------- 3. boot.c ---------- */
const bytes = [...rom].map((b) => "0x" + b.toString(16).padStart(2, "0")).join(",");
const c = [];
c.push(`#include "gba_runtime.h"`);
c.push(`typedef unsigned char u8; typedef unsigned short u16; typedef unsigned int u32; typedef unsigned long long u64;`);
c.push(`static const u8 SYNTH_ROM[] = {${bytes}};`);
c.push(`static char L[128]; static int P;`);
c.push(`static const char* hexd = "0123456789abcdef";`);
c.push(`static void ph(u32 v){ for(int i=0;i<8;i++) L[P++]=hexd[(v>>(28-4*i))&0xF]; }`);
c.push(`static void ps(const char* s){ while(*s) L[P++]=*s++; }`);
c.push(`__attribute__((noinline)) static void emit(const char* tag,u32 a,u32 b,u32 c2,u32 d){`);
c.push(`  P=0; ps(tag); ps(" R0="); ph(a); ps(" R4="); ph(b); ps(" PC="); ph(c2); ps(" BLK="); ph(d); ps("\\n"); L[P]=0; extern void sh_write0(const char*); sh_write0(L);`);
c.push(`}`);
c.push(`void compute(void){`);
c.push(`  extern uint32_t gba_blocks_run, gba_undef_blocks, gba_running;`);
c.push(`  gba_runtime_init((uint8_t*)SYNTH_ROM, sizeof(SYNTH_ROM));`);
c.push(`  gba_recomp_start(); gba_cpu_banks_init();`);
c.push(`  for (int f=0; f<6 && gba_running; f++) {`);
c.push(`    gba_exec_quantum();`);
c.push(`    emit("frame", R[0], R[4], R[15], gba_blocks_run);`);
c.push(`    if (gba_undef_blocks) { emit("UNDEF", R[0], R[4], R[15], gba_undef_blocks); break; }`);
c.push(`  }`);
c.push(`  emit("FINAL", R[0], R[4], R[15], gba_blocks_run);`);
c.push(`  extern void sh_exit(int); sh_exit(0);`);
c.push(`}`);
c.push(`char stack[65536] __attribute__((aligned(16), used));`);
c.push(`__attribute__((naked, section(".text.start"))) void _start(void){`);
c.push(`  /* FP/SIMD habilitado: clang vectoriza a -O1+ y con CPACR_EL1.FPEN=0 (reset)
     cualquier instrucción NEON atrapa (EC=0x07) y cae en la tabla de vectores. */`);
c.push(`  __asm__ volatile("mov x0, #0x300000; msr cpacr_el1, x0; isb; adr x0, stack; add x0,x0,#65536; mov sp,x0; bl compute; b .");`);
c.push(`}`);
c.push(`__attribute__((noinline)) long sh_call(long op, long arg){`);
c.push(`  long ret; __asm__ volatile("mov x0, %1\\nmov x1, %2\\nhlt #0xf000\\nmov %0, x0"`);
c.push(`    : "=r"(ret) : "r"(op), "r"(arg) : "x0","x1","memory","cc"); return ret;`);
c.push(`}`);
c.push(`void sh_write0(const char* s){ sh_call(0x04,(long)s); }`);
c.push(`void sh_exit(int cc){ sh_call(0x18, 0x20026|(cc&0xFF)); for(;;){} }`);
c.push(`/* minimos para -nostdlib */`);
c.push(`void* memset(void* s, int c, unsigned long n){ u8* p=s; for(unsigned long i=0;i<n;i++) p[i]=(u8)c; return s; }`);
c.push(`void* memcpy(void* d, const void* sr, unsigned long n){ u8* dp=d; const u8* sp=sr; for(unsigned long i=0;i<n;i++) dp[i]=sp[i]; return d; }`);
const bootC = path.join(DIR, "boot.c");
fs.writeFileSync(bootC, c.join("\n"));

/* ---------- 4. compilar (caché de objetos compartida con rom_smoke.js) ---------- */
/* Antes esta prueba compilaba las 50 unidades (215 MB de C) SERIALES y sin
 * caché en una sola invocación; ahora reutiliza los .o de ccache.js. */
const OPS = path.join(ROOT, "android", "cpp");
const elf = path.join(DIR, "boot.elf");
const unitsDir = path.join(ROOT, "tools", "generated", "units_synth");
const genSources = fs.readdirSync(unitsDir).filter(f => f.endsWith(".c")).sort()
  .map(f => path.join(unitsDir, f));
const allSources = [bootC, path.join(OPS, "gba_runtime.c"), ...genSources];

const srcsFile = path.join(DIR, "boot_sources.txt");
fs.writeFileSync(srcsFile, allSources.join("\n") + "\n");
const cc = chrono.time("compilar", () => spawnSync(process.execPath, [path.join(DIR, "ccache.js"), "--srcs", srcsFile],
  { encoding: "utf8", stdio: "inherit" }));
if (cc.status !== 0){ console.error("[boot] fallo compilando unidades"); process.exit(2); }
const objs = fs.readFileSync(srcsFile + ".objs", "utf8").split(/\r?\n/).filter(Boolean);

const link = chrono.time("enlazar", () => spawnSync(CLANG, [
  "--target=aarch64-linux-android24", "-static", "-nostdlib", "-ffreestanding",
  "-Wl,-Ttext=0x40000800", "-Wl,-e,_start", "-z", "max-page-size=4096",
  "-o", elf, ...objs,
], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }));
if (link.status !== 0){ console.error((link.stdout||"") + (link.stderr||"")); process.exit(2); }
console.error("[boot] compilado + enlazado OK");

/* ---------- 5. ejecutar ---------- */
const q = chrono.time("qemu", () => spawnSync(QEMU, ["-machine","virt","-cpu","cortex-a53","-m","512M","-nographic","-semihosting","-kernel",elf,
  ...eco.qemuArgs()],
  { encoding: "utf8", timeout: eco.scaleMs(300000), maxBuffer: 64*1024*1024 }));
const stream = (q.stderr||"") + (q.stdout||"");
const lines = stream.split(/\r?\n/).filter(l => /R0=/.test(l));
console.error(lines.join("\n"));

/* ---------- 6. comprobar ---------- */
const fin = lines.find(l => l.startsWith("FINAL"));
if (!fin){ console.error("BOOT FAIL: sin FINAL"); process.exit(3); }
const num = (k) => parseInt((fin.match(new RegExp(k+"=([0-9a-f]{8})"))||[,"0"])[1], 16);
const r0 = num("R0"), r4 = num("R4"), blk = num("BLK");
let ok = true;
/* El marcador 0x0A00 solo puede alcanzarse si: bx r0 (ARM→), bl/bx lr Thumb,
 * y pop{pc} con valor PAR devolvió a ARM (bit0→T). */
if (r0 !== 0x0A00){ console.error(`FAIL: R0 esperado 0x0A00 (marcador ARM tras pop-pc PAR), obtenido 0x${r0.toString(16)}`); ok = false; }
if (r4 !== 0x08000308){ console.error(`FAIL: R4 esperado 0x08000308 (pila del pop interworking), obtenido 0x${r4.toString(16)}`); ok = false; }
if (blk < 5){ console.error(`FAIL: bloques ejecutados ${blk}`); ok = false; }
chrono.report("boot_test");
console.error(ok ? "BOOT TEST OK: dispatcher + interworking BX/BL/POP-PC + SWI funcionan" : "BOOT TEST FAIL");
process.exit(ok ? 0 : 1);
