#!/usr/bin/env node
/* Intérprete de las trazas del harness (tools/tests/smoke_out/qemu_live.log).
 * Formato: "trace: <tag> <valor>"; el byte alto del tag identifica al emisor y
 * los bits 0-23 son datos, SIEMPRE enmascarados (& 0x00FFFFFF) al emitir para
 * que un valor grande no desplace el prefijo y se lea como otro emisor.
 *   bt <clave> <n>    n-ésimo bloque del dispatcher
 *   0x2A......        escritura en IWRAM; valor = PC que escribe
 *   0x2C<c><count>    DMA: canal (2 bits) + cuenta; valor = fuente (offset ROM)
 *   0x2D<src24>       DMA: valor = destino completo
 *   0x0B<src24>       CpuSet/CpuFastSet; valor = destino
 *   0x570000nn        entrada SWI; valor = R0. nn = número REAL de BIOS:
 *                     00 SoftReset · 01 RegisterRamReset · 02 Halt · 03 Stop ·
 *                     04 IntrWait · 05 VBlankIntrWait · 06 Div · 0B CpuSet…
 *   0x5A00000m        SoftReset (00h): m=1 destino ROM, m=2 WRAM (flag 0x03007FFA)
 *   0x55<clave24>     clave INDEFINIDA (el bloqueo del dispatcher); valor =
 *                     clave del bloque anterior (gba_trace_prev_key)
 * Uso: node tools/tests/iw_parse.js [log]
 */
"use strict";
const fs = require("fs");
const p = process.argv[2] || "tools/tests/smoke_out/qemu_live.log";
const lines = fs.readFileSync(p, "utf8").split(/\r?\n/);
const iw = [], dmaHead = [], dmaDst = [], cpuset = [], swi = [], bt = [], zones = [], undefs = [];
for (const l of lines) {
  if (l.startsWith("bt ")) { const [, k, n] = l.split(/\s+/); bt.push({ k: parseInt(k, 16), n: parseInt(n, 16) }); continue; }
  if (!l.startsWith("trace:")) continue;
  const [, a, b] = l.split(/\s+/);
  const tag = parseInt(a, 16), val = parseInt(b, 16);
  const hi = (tag >>> 24) & 0xFF, lo = tag & 0x00FFFFFF;
  if (hi === 0x2A) iw.push({ addr: 0x03000000 | lo, pc: val });
  else if (hi === 0x2C) dmaHead.push({ ch: (lo >> 20) & 3, cnt: lo & 0xFFFFF, src: val });
  else if (hi === 0x2D) dmaDst.push({ src: lo, dst: val });
  else if (hi === 0x2E) zones.push({ dst: 0x03000000 | lo, src: val });
  else if (hi === 0x0B) cpuset.push({ src: 0x08000000 | lo, dst: val });
  else if (hi === 0x55) undefs.push({ key24: lo, prev: val });
  else if (hi === 0x57) swi.push({ n: lo & 0xFF, r0: val });
}
const hex = (v, w = 8) => "0x" + v.toString(16).padStart(w, "0");
const isCode = a => a >= 0x03000000 && a < 0x03007D00;

console.log(`bloques bt: ${bt.length}` + (bt.length ? `  último ${hex(bt[bt.length - 1].k)}` : ""));
console.log(`CpuSet: ${cpuset.length} | DMA: ${dmaDst.length} | escrituras IWRAM: ${iw.length} | SWI: ${swi.length} | indefinidas: ${undefs.length}`);

const mov = [];
for (const c of cpuset) if (isCode(c.dst)) mov.push({ kind: "CpuSet", src: c.src, dst: c.dst });
for (let i = 0; i < dmaHead.length; i++) {
  const d = dmaDst[i]; if (!d || !isCode(d.dst)) continue;
  mov.push({ kind: "DMA" + dmaHead[i].ch, src: 0x08000000 | d.src, dst: d.dst, cnt: dmaHead[i].cnt });
}
if (mov.length) {
  console.log("--- transferencias hacia zona de código de IWRAM (la causa del UNDEF) ---");
  for (const m of mov)
    console.log(`  ${m.kind}  src=${hex(m.src)}  dst=${hex(m.dst)}` + (m.cnt !== undefined ? `  count=${hex(m.cnt, 5)}` : ""));
} else console.log("--- ninguna transferencia a código de IWRAM en esta ventana ---");

if (zones.length) {
  console.log("--- zona 0x03003xxx copiada (muestreada cada 16 elementos) ---");
  const runs = [];
  const zs = [...zones].sort((a, b) => a.dst - b.dst);
  for (const z of zs) {
    const last = runs[runs.length - 1];
    if (last && z.dst - last.dstLast <= 4 * (last.step || 4) + 8) { last.dstLast = z.dst; last.n++; }
    else runs.push({ dstFirst: z.dst, dstLast: z.dst, srcFirst: z.src, n: 1, step: 4 });
  }
  for (const r of runs.slice(0, 12))
    console.log(`  dst=${hex(r.dstFirst)}..${hex(r.dstLast)}  src=${hex(0x08000000 | r.srcFirst)}..${hex((0x08000000 | r.srcFirst) + (r.dstLast - r.dstFirst))}  (${r.n} muestras)`);
}
if (iw.length) {
  console.log("--- escrituras IWRAM por PC escritor ---");
  const byPc = new Map();
  for (const e of iw) { if (!byPc.has(e.pc)) byPc.set(e.pc, []); byPc.get(e.pc).push(e.addr); }
  const rank = [...byPc.entries()].sort((a, b) => b[1].length - a[1].length).slice(0, 12);
  for (const [pc, addrs] of rank) {
    const lo = Math.min(...addrs), hi = Math.max(...addrs);
    console.log(`  PC=${hex(pc)}  ${hex(lo)}..${hex(hi)}  n=${addrs.length}`);
  }
}
if (undefs.length) {
  console.log("--- claves indefinidas (el dispatcher paró aquí) ---");
  const cnt = new Map();
  for (const u of undefs) cnt.set(u.key24, (cnt.get(u.key24) || 0) + 1);
  const byPrev = new Map();
  for (const u of undefs) { if (!byPrev.has(u.key24)) byPrev.set(u.key24, u.prev); }
  const rank = [...cnt.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10);
  for (const [k24, c] of rank) {
    const prev = byPrev.get(k24) || 0;
    const full = ((prev >>> 24) << 24 | k24) >>> 0;   /* base inferida del bloque previo */
    console.log(`  clave ~${hex(full)} (…${hex(k24, 6)}) n=${c}  previa=${hex(prev)}`);
  }
}
if (swi.length) {
  const cnt = new Map();
  for (const s of swi) cnt.set(s.n, (cnt.get(s.n) || 0) + 1);
  console.log("--- SWI por número ---");
  for (const [n, c] of [...cnt.entries()].sort((a, b) => b[1] - a[1])) console.log(`  SWI ${hex(n, 2)}: ${c}`);
}
