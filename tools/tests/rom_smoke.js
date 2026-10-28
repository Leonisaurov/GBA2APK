#!/usr/bin/env node
/*
 * rom_smoke.js — Smoke test OFFLINE con el ROM real: ejecuta N frames del
 * dispatcher + runtime reales compilados a ARM64 bajo qemu-system-aarch64,
 * vuelca el framebuffer por semihosting (archivo fb.raw) y lo convierte a
 * PNG para inspección visual — sin tocar el dispositivo.
 *
 * Uso: node tools/tests/rom_smoke.js [rom] [frames]
 * Salida: tools/tests/smoke_out/fb.png y resumen en stderr.
 */
"use strict";
const fs = require("fs");
const path = require("path");
const zlib = require("zlib");
const { spawnSync } = require("child_process");
const eco = require("../eco.js");
const chrono = require("../chrono.js");

eco.banner();

const DIR = __dirname;
const ROOT = path.join(DIR, "..", "..");
const CLANG = "C:\\Users\\leoni\\Android\\Sdk\\ndk\\26.1.10909125\\toolchains\\llvm\\prebuilt\\windows-x86_64\\bin\\clang.exe";
const QEMU = "C:\\Program Files\\QEMU\\qemu-system-aarch64.exe";
const romPath = process.argv[2] || path.join(ROOT, "Pokemon - FireRed Version (USA, Europe) (Rev 1).gba");
const FRAMES = parseInt(process.argv[3] || "15", 10);
const OUT = path.join(DIR, "smoke_out");
fs.mkdirSync(OUT, { recursive: true });

/* El ROM NO se embebe como base64: lo carga QEMU en RAM del huésped con
 * -device loader (ver ROM_GUEST_ADDR). Embeberlo costaba un smoke.c de 23MB
 * (clang lexando un literal de 22MB) + decodificarlo en el guest con b64d(),
 * que hace una búsqueda lineal de 64 entradas POR CARÁCTER (~700M de
 * iteraciones bajo TCG). */
const ROM_GUEST_ADDR = "0x80000000";
/* QEMU parte los argumentos de -device TAMBIÉN en los espacios, así que el ROM
 * se copia a una ruta sin espacios ni comas dentro de smoke_out. */
const ROM_FLAT = path.join(OUT, "rom.bin");
fs.copyFileSync(romPath, ROM_FLAT);
if (/[,\s]/.test(ROM_FLAT)) {
  console.error(`[smoke] la ruta ${ROM_FLAT} contiene espacios/comas: -device loader no lo admite`);
  process.exit(2);
}
const romSize = fs.statSync(ROM_FLAT).size;
console.error(`[smoke] ROM ${romSize} bytes, frames=${FRAMES}`);

/* 1. recompilar el ROM real (unidades) */
const maxBlocks = process.env.SMOKE_BLOCKS || "100000";
let r = chrono.time("recompilar", () => spawnSync(process.execPath, [path.join(ROOT, "tools", "recompiler.js"), romPath, maxBlocks], { encoding: "utf8" }));
if (r.status !== 0){ console.error(r.stderr); process.exit(2); }
console.error(r.stderr.split("\n").filter(l => l.includes("Bloques") || l.includes("Instrucciones")).join("\n"));

/* 2. smoke.c (sin ROM: lo inyecta QEMU en ROM_GUEST_ADDR) */
const c = [];
c.push(`#include "gba_runtime.h"`);
c.push(`typedef unsigned char u8; typedef unsigned short u16; typedef unsigned int u32;`);
c.push(`/* ROM precargado por "-device loader" en esta dirección de RAM del huésped */`);
c.push(`#define ROM_GUEST_ADDR ${ROM_GUEST_ADDR}UL`);
c.push(`#define ROM_GUEST_LEN  ${romSize}u`);
c.push(`__attribute__((noinline)) long sh_call(long op, long arg){`);
c.push(`  long ret; __asm__ volatile("mov x0, %1\\nmov x1, %2\\nhlt #0xf000\\nmov %0, x0"`);
c.push(`    : "=r"(ret) : "r"(op), "r"(arg) : "x0","x1","memory","cc"); return ret; }`);
c.push(`void sh_write0(const char* s){ sh_call(0x04,(long)s); }`);
c.push(`void sh_exit(int cc){ sh_call(0x18, 0x20026|(cc&0xFF)); for(;;){} }`);
c.push(`static char L[160]; static int P;`);
c.push(`static const char* hexd="0123456789abcdef";`);
c.push(`static void ph(u32 v){ for(int i=0;i<8;i++) L[P++]=hexd[(v>>(28-4*i))&0xF]; }`);
c.push(`static void ps(const char*s){ while(*s) L[P++]=*s++; }`);
c.push(`static void emit(const char*t,u32 a,u32 b,u32 cc2,u32 d){ P=0; ps(t); ps(" PC="); ph(a); ps(" T="); ph(b); ps(" BLK="); ph(cc2); ps(" UNDEF="); ph(d); ps("\\n"); L[P]=0; extern void sh_write0(const char*); sh_write0(L); }`);
c.push(`void compute(void){`);
c.push(`  extern uint32_t gba_blocks_run, gba_undef_blocks, gba_running, gba_last_key;`);
c.push(`  u8* rombin = (u8*)ROM_GUEST_ADDR;`);
c.push(`  gba_runtime_init(rombin, ROM_GUEST_LEN); gba_recomp_start(); gba_cpu_banks_init();`);
c.push(`  emit("pre", R[15], 0, 0, 0);`);
c.push(`  for (int f=0; f<${FRAMES} && gba_running; f++) {`);
c.push(`    if (f == 0) emit("q0", 0, 0, 0, 0);`);
c.push(`    gba_exec_quantum();`);
c.push(`    /* instantánea de estado cuando el arranque no avanza: registros del`);
c.push(`     * hilo principal al cerrar el frame (R[15] ya es el tick PC) */`);
c.push(`    if (f >= 2) { char rl[9]; rl[8]=0;`);
c.push(`      for (int q=0;q<16;q++){ rl[0]=hexd[(q>>4)&0xF]; rl[1]=hexd[q&0xF]; rl[2]=0;`);
c.push(`        emit(rl, R[q], 0, 0, 0); }`);
c.push(`      emit("cps", CPSR, gba_last_key, 0, 0); }`);
c.push(`    /* No hay umbral de "stuck" por bloques: un frame GBA son 280896 ciclos
     * y con ~1,2 ciclos/bloque son ~234000 bloques, así que cualquier tope fijo
     * menor marca STUCK un frame perfectamente sano (falso positivo medido). El
     * único cuelgue real posible es DENTRO de un bloque o helper, y eso lo corta
     * el timeout de QEMU, no este contador. */`);
c.push(`    emit("tick", R[15], (CPSR>>5)&1, gba_blocks_run, gba_undef_blocks);`);
c.push(`    /* diagnóstico de arranque: estado de IRQ/IO al cerrar el frame */`);
c.push(`    { extern uint32_t gba_cycles;`);
c.push(`    emit("hw", gba_rh(0x04000200) | ((u32)gba_rh(0x04000202)<<16),`);
c.push(`         (gba_rw(0x04000208)&1) | ((u32)gba_rh(0x04000000)<<16),`);
c.push(`         gba_rw(0x03007FFC),`);
c.push(`         (gba_rh(0x04000130)&0x3FF) | ((u32)gba_rh(0x03007FF8)<<10) | ((u32)((gba_cycles*228u)/280896u)<<26)); }`);
c.push(`    /* anillo de transiciones PC->PC y últimas punteros leídos del juego */`);
c.push(`    { extern uint32_t gba_xring[][2], gba_xring_i, gba_rd_a[24], gba_rd_v[24], gba_rd_k[24], gba_rd_i,`);
c.push(`                 gba_wr_a[16], gba_wr_v[16], gba_wr_k[16], gba_wr_i;`);
c.push(`      for (u32 k=0;k<16;k++) { u32 i=(gba_xring_i-16u+k)%16u;`);
c.push(`        emit("tr", gba_xring[i][0], gba_xring[i][1], i, gba_xring_i); }`);
c.push(`      for (u32 k=0;k<24;k++) { u32 i=(gba_rd_i-24u+k)%24u;`);
c.push(`        emit("rd", gba_rd_a[i], gba_rd_v[i], gba_rd_k[i], i); }`);
c.push(`      for (u32 k=0;k<16;k++) { u32 i=(gba_wr_i-16u+k)%16u;`);
c.push(`        emit("wr", gba_wr_a[i], gba_wr_v[i], gba_wr_k[i], i); }`);
c.push(`      extern uint32_t gba_w1_k[32], gba_w1_v[32], gba_w1_n[32], gba_w1_e[32], gba_w1_i;`);
c.push(`      for (u32 k=0;k<32;k++) { u32 i=(gba_w1_i-32u+k)%32u;`);
c.push(`        emit("w1", gba_w1_e[i], gba_w1_k[i], gba_w1_n[i], gba_w1_v[i]); }`);
c.push(`      extern uint32_t gba_bz_a[16], gba_bz_v[16], gba_bz_k[16], gba_bz_r12[16], gba_bz_cpsr[16], gba_bz_i;`);
c.push(`      for (u32 k=0;k<16;k++) { u32 i=(gba_bz_i-16u+k)%16u;`);
c.push(`        emit("bz", gba_bz_a[i], gba_bz_v[i], gba_bz_k[i], gba_bz_r12[i]);`);
c.push(`        emit("bzc", gba_bz_cpsr[i], 0, 0, 0); }`);
c.push(`      extern uint32_t gba_w2_a[16], gba_w2_v[16], gba_w2_k[16], gba_w2_e[16], gba_w2_i;`);
c.push(`      for (u32 k=0;k<16;k++) if (k < gba_w2_i) {`);
c.push(`        emit("w2", gba_w2_a[k], gba_w2_v[k], gba_w2_k[k], gba_w2_e[k]); } }`);
c.push(`  }`);
c.push(`  emit("RESULT", R[15], (CPSR>>5)&1, gba_blocks_run, gba_undef_blocks);`);
/* volcado de memoria huésped por el canal emit (hex8 fiable; el volcador de
 * bytes produce nibbles sueltos y hace leer garbage donde no la hay) */
c.push(`  { extern u8 gba_mem[];`);
/* validación del canal: leer por gba_rw una palabra del ROM que ya conocemos
 * (0x0800039c del pool = 0x03007438). Si sz no lo reproduce, el canal miente. */
c.push(`    emit("sz", gba_rw(0x0800039cu), 0x03007438u, gba_rw(0x08000248u), 0xe3a03301u);`);
c.push(`    u32 rngs[][2] = {{0x03003540,0x80},{0x03007DE0,0x40},{0x03007F00,0x20},{0x02011000,0x40},{0x08000300,0x100},{0x02000000,0x60},{0x02024800,0x40},{0x03007420,0x20},{0x020000c0,0x40},{0x03003640,0x40}};`);
c.push(`    for (int r=0;r<(int)(sizeof(rngs)/sizeof(rngs[0]));r++) for (u32 o=0;o<rngs[r][1];o+=4) {`);
c.push(`      u32 a=rngs[r][0]+o, v;`);
c.push(`      if (a >= 0x08000000u) v = (a+3<ROM_GUEST_LEN)? (u32)rombin[a-0x08000000] | ((u32)rombin[a-0x08000000+1]<<8) | ((u32)rombin[a-0x08000000+2]<<16) | ((u32)rombin[a-0x08000000+3]<<24) : 0;`);
c.push(`      else v = (u32)gba_mem[a] | ((u32)gba_mem[a+1]<<8) | ((u32)gba_mem[a+2]<<16) | ((u32)gba_mem[a+3]<<24);`);
c.push(`      emit("mw", a, v, 0, 0); } }`);
/* El framebuffer se vuelca por SYS_WRITE0 (0x04), el ÚNICO canal semihosting
 * que funciona en qemu-system 11.1 en modo bare-metal. Medido con
 * semi_probe.c: SYS_OPEN devuelve -1 para los 12 modos (también con
 * userspace=on — los ops de fichero están restringidos a ring 0) y escribir
 * contra ese handle -1 COLGA la VM consumiendo un núcleo hasta el timeout.
 * SYS_WRITE(0x05) sobre los handles 1/2 devuelve «éxito» pero descarta los
 * bytes. Por eso se manda como texto hexadecimal. */
c.push(`  { extern void sh_write0(const char*); static char hx[964];`);
c.push(`    u16* fb16 = (u16*)gba_get_fb_ptr();`);
c.push(`    sh_write0("FBHEX-BEGIN\\n");`);
c.push(`    for (int y=0;y<160;y++){ int p=0;`);
c.push(`      for (int x=0;x<240;x++){ u16 v=fb16[y*240+x];`);
c.push(`        hx[p++]=hexd[(v>>12)&0xF]; hx[p++]=hexd[(v>>8)&0xF];`);
c.push(`        hx[p++]=hexd[(v>>4)&0xF];  hx[p++]=hexd[v&0xF]; }`);
c.push(`      hx[p++]='\\n'; hx[p]=0; sh_write0(hx); }`);
c.push(`    sh_write0("FBHEX-END\\n"); }`);
c.push(`  extern void sh_exit(int); sh_exit(0);`);
c.push(`}`);
c.push(`void* memset(void*s,int c,u32 n){ u8*p=s; for(u32 i=0;i<n;i++)p[i]=(u8)c; return s; }`);
c.push(`void* memcpy(void*d,const void*sr,u32 n){ u8*dp=d; const u8*sp=sr; for(u32 i=0;i<n;i++)dp[i]=sp[i]; return d; }`);
c.push(`char stack[67108864] __attribute__((aligned(16), used));`);
c.push(`__attribute__((naked, section(".text.start"))) void _start(void){`);
c.push(`  /* pila por encima del BSS (~600MB de gba_mem+roms) */`);
/* FP/SIMD habilitado: clang vectoriza a -O1+ y con CPACR_EL1.FPEN=0 (valor de
 * reset) cualquier instrucción NEON atrapa (EC=0x07) y cae en la tabla de vectores. */
c.push(`  __asm__ volatile("mov x0, #0x300000; msr cpacr_el1, x0; isb; ldr x0, =0x69000000; mov sp, x0; bl compute; b ."); }`);
const elf = path.join(OUT, "smoke.elf");
fs.writeFileSync(path.join(OUT, "smoke.c"), c.join("\n"));

/* 3. compilar: caché de objetos COMPARTIDA con boot_test.js (ver ccache.js) */
/* Se borra ANTES de compilar: si la compilación falla, el proceso sale y el log
 * de la corrida anterior queda intacto — y leerlo como si fuera el actual hace
 * parecer válida una prueba que ni siquiera corrió. */
try { if (fs.existsSync(path.join(OUT, "qemu_live.log"))) fs.unlinkSync(path.join(OUT, "qemu_live.log")); } catch (e) {
  console.error(`[smoke] no se puede borrar qemu_live.log: ${e.code} — hay un QEMU huérfano con el fichero abierto:`);
  console.error("  tasklist | grep -i qemu   →   taskkill /F /PID <pid>");
  process.exit(3);
}
const OPS = path.join(ROOT, "android", "cpp");
const unitsDir = path.join(ROOT, "tools", "generated", "units");
const genSources = fs.readdirSync(unitsDir).filter(f => f.endsWith(".c")).sort().map(f => path.join(unitsDir, f));
const { compileFlags: ccacheFlags } = require("./ccache.js");

/* Unidades y runtime van en espacios de flags DISTINTOS aunque las flags sean
 * las mismas: el identificador del caché es el MD5 de las flags, así que dos
 * juegos idénticos producen dos cachés separadas. Suena a capricho pero es lo
 * que impide que tocar gba_runtime.c (1,4 s) invalide los 215 MB de unidades
 * (23 min a -O2 en eco). Sin esto, cada ajuste de depuración pagaba el cuerpo
 * completo. */
const unitFlags = ccacheFlags(), cheapFlags = unitFlags.concat(["-DGBA_TEST_RUNTIME"]);
const ufFile = path.join(OUT, "flags_units.txt"), cfFile = path.join(OUT, "flags_cheap.txt");
fs.writeFileSync(ufFile, unitFlags.join("\n") + "\n");
fs.writeFileSync(cfFile, cheapFlags.join("\n") + "\n");

const unitsSrc = path.join(OUT, "sources_units.txt");
fs.writeFileSync(unitsSrc, genSources.join("\n") + "\n");
const cheapSrc = path.join(OUT, "sources_cheap.txt");
fs.writeFileSync(cheapSrc, [path.join(OPS, "gba_runtime.c"), path.join(OUT, "smoke.c")].join("\n") + "\n");

const cu = chrono.time("compilar(unidades)", () => spawnSync(process.execPath,
  [path.join(DIR, "ccache.js"), "--srcs", unitsSrc, "--flags", ufFile], { encoding: "utf8", stdio: "inherit" }));
if (cu.status !== 0){ console.error("[smoke] fallo compilando unidades"); process.exit(2); }
const cc = chrono.time("compilar(runtime)", () => spawnSync(process.execPath,
  [path.join(DIR, "ccache.js"), "--srcs", cheapSrc, "--flags", cfFile], { encoding: "utf8", stdio: "inherit" }));
if (cc.status !== 0){ console.error("[smoke] fallo compilando runtime"); process.exit(2); }
const objs = fs.readFileSync(unitsSrc + ".objs", "utf8").split(/\r?\n/).filter(Boolean)
  .concat(fs.readFileSync(cheapSrc + ".objs", "utf8").split(/\r?\n/).filter(Boolean));
const linkArgs = ["--target=aarch64-linux-android24", "-static", "-nostdlib", "-ffreestanding",
  "-Wl,-Ttext=0x40000800", "-Wl,-e,_start", "-z", "max-page-size=4096", "-o", elf, ...objs];
const lkk = chrono.time("enlazar", () => spawnSync(CLANG, linkArgs, { encoding: "utf8" }));
if (lkk.status !== 0){ console.error((lkk.stdout || "") + (lkk.stderr || "")); process.exit(2); }
console.error("[smoke] ELF enlazado, ejecutando QEMU...");

/* 4. ejecutar — semihosting a chardev de fichero (flush por escritura, visible en vivo) */
const livePath = path.join(OUT, "qemu_live.log");
/* Si no se puede borrar es que otro QEMU huérfano lo tiene abierto (matar el
 * script no mata la VM). Borrarlo a la fuerza dejaría leer el log de OTRA
 * ejecución, que es justo lo que hace parecer verde una prueba falsa. */
if (fs.existsSync(livePath)) {
  try { fs.unlinkSync(livePath); }
  catch (e) {
    console.error(`[smoke] no se puede borrar ${livePath}: ${e.code}`);
    console.error("[smoke] hay un QEMU huérfano con el fichero abierto. Localizar y matar:");
    console.error("  tasklist | grep -i qemu   →   taskkill /F /PID <pid>");
    process.exit(3);
  }
}
/* el stderr de QEMU va a un fichero: sin él, un -device mal formado aborta la
 * VM y la prueba solo dice "SIN RESULT" (con el log vacío y sin pista alguna) */
const errPath = path.join(OUT, "qemu_stderr.log");
const errFd = fs.openSync(errPath, "w");
const q = chrono.time("qemu", () => spawnSync(QEMU, ["-machine","virt","-cpu","cortex-a53","-m","2G","-nographic",
  "-device", `loader,force-raw=on,addr=${ROM_GUEST_ADDR},file=${ROM_FLAT}`,
  "-chardev", `file,id=shout,path=${livePath}`, "-semihosting-config", "enable=on,chardev=shout",
  "-kernel", elf, ...eco.qemuArgs()],
  { timeout: eco.scaleMs(5400000), cwd: OUT, stdio: ["ignore", "ignore", errFd] }));
fs.closeSync(errFd);
const stream = fs.existsSync(livePath) ? fs.readFileSync(livePath, "utf8") : "";
const res = stream.split(/\r?\n/).find(l => l.includes("RESULT"));
/* QEMU sale con código 1 al recibir el SYS_EXIT del harness, así que solo es
 * sospechoso si además no se obtuvo RESULT */
if (q.status !== 0 && !res) {
  const qerr = fs.readFileSync(errPath, "utf8");
  console.error(`[smoke] QEMU terminó con exit ${q.status}:\n` + qerr.slice(0, 1500));
}
console.error("[smoke] " + (res || "SIN RESULT: " + stream.slice(0, 400)));

/* 5. FBHEX (vía SYS_WRITE0) → fb.raw → PNG (RGB565 → RGB888) */
chrono.begin("fb→png");
const hb = stream.indexOf("FBHEX-BEGIN"), he = stream.indexOf("FBHEX-END");
if (hb >= 0 && he > hb) {
  const hex = stream.slice(hb + "FBHEX-BEGIN".length, he).replace(/[^0-9a-f]/g, "");
  if (hex.length === 160 * 240 * 4) fs.writeFileSync(path.join(OUT, "fb.raw"), Buffer.from(hex, "hex"));
  else console.error(`[smoke] FBHEX truncado: ${hex.length} hex de ${160*240*4}`);
}
const fbr = path.join(OUT, "fb.raw");
if (fs.existsSync(fbr)) {
  const raw = fs.readFileSync(fbr);
  const W = 240, H = 160;
  const rows = [];
  for (let y = 0; y < H; y++) {
    const row = Buffer.alloc(1 + W*3);
    for (let x = 0; x < W; x++) {
      const v = raw.readUInt16LE((y*W+x)*2);
      row[1+x*3+0] = ((v>>11)&0x1F)*255/31;
      row[1+x*3+1] = (((v>>5)&0x3F)*255/63);
      row[1+x*3+2] = ((v&0x1F)*255/31);
    }
    rows.push(row);
  }
  const idat = zlib.deflateSync(Buffer.concat(rows));
  function chunk(type, data){
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type,"ascii"), data]);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td) >>> 0);
    return Buffer.concat([len, td, crc]);
  }
  let crcTable = null;
  function crc32(buf){
    if (!crcTable){ crcTable = []; for (let n=0;n<256;n++){ let c=n; for(let k=0;k<8;k++) c = c&1 ? 0xEDB88320 ^ (c>>>1) : c>>>1; crcTable[n]=c>>>0; } }
    let c = 0xFFFFFFFF;
    for (const b of buf) c = crcTable[(c ^ b) & 0xFF] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
  }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(W,0); ihdr.writeUInt32BE(H,4); ihdr[8]=8; ihdr[9]=2;
  const png = Buffer.concat([Buffer.from([0x89,0x50,0x4E,0x47,0x0D,0x0A,0x1A,0x0A]),
    chunk("IHDR", ihdr), chunk("IDAT", idat), chunk("IEND", Buffer.alloc(0))]);
  fs.writeFileSync(path.join(OUT, "fb.png"), png);
  console.error("[smoke] PNG escrito: " + path.join(OUT, "fb.png") + " (" + png.length + " bytes)");
} else {
  console.error("[smoke] sin fb.raw");
}
chrono.tick("fb→png");
chrono.report(`rom_smoke ${FRAMES} frames`);
