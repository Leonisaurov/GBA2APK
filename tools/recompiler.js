#!/usr/bin/env node
/*
 * recompiler.js — Recompilador estático GBA (ARM7TDMI) → C
 *
 * Lee un ROM GBA, descubre TODOS los bloques básicos alcanzables desde el
 * entry point (BFS por ramas estáticas; las indirectas —BX, LDR PC, POP PC—
 * se resuelven en tiempo de ejecución contra la tabla de bloques), y genera
 * C equivalente compilado a ARM64 nativo. No emula la CPU: traduce cada
 * instrucción a C que llama al núcleo semántico (gba_ops.h) y al runtime.
 *
 * Estados: cada bloque lleva clave (addr & ~1) | (Thumb?1:0). El dispatcher
 * enruta por PC + bit T del CPSR.
 *
 * El desensamblado/traducción viven en arm.js (importable por las pruebas).
 *
 * Uso: node tools/recompiler.js <rom.gba> [max-bloques]
 * Salida: tools/generated/units/uXXX.c + units/master.c (unidades de 2048 bloques)
 */

"use strict";

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { disasmARM, translateARM, disasmThumb, translateThumb } = require("./arm.js");

// ---------------------------------------------------------------------------
// 1. LECTURA DEL ROM
// ---------------------------------------------------------------------------

const romPath = process.argv[2] || "../../roms/rom.gba";
const maxBlocks = parseInt(process.argv[3] || "20000", 10);
const rom = fs.readFileSync(romPath);

/* Sello de la generación. Medido: en la pasada caliente (215 MB de .o ya
 * cacheados) RE-GENERAR el C cuesta 21,7 s de los 29,3 s totales. Si el ROM y el
 * tope de bloques no cambian y el directorio tiene exactamente los ficheros que
 * dejamos la vez anterior, no hay nada que hacer. */
/* Directorio de unidades por prueba: boot_test (ROM sintético, 1000 bloques) y
 * rom_smoke (ROM real) escribían en el MISMO `units`, así que cada vez que se
 * alternaba entre ambas se borraba la caché de la otra y la pasada completa volvía
 * a pagar los 215 MB (medido: 7 m 47 s en vez de 30 s). argv[4] = --out <subdir>. */
const unitsName = (() => {
  const i = process.argv.indexOf("--out");
  return i > 0 && process.argv[i + 1] ? process.argv[i + 1].replace(/[^A-Za-z0-9_-]/g, "_") : "units";
})();
const unitsDirEarly = path.join(__dirname, "generated", unitsName);
const stampFile = path.join(__dirname, "generated", unitsName + "_stamp.json");
/* Las relocaciones declaradas cambian lo generado: entran en la clave del sello,
 * si no una edición de iwram_relocs.json quedaría invisibles y el smoke seguiría
 * usando unidades viejas. */
let relocKey = "", seedKey = "";
try { relocKey = fs.readFileSync(path.join(__dirname, "iwram_relocs.json"), "utf8"); } catch (e) { relocKey = "-"; }
/* Las semillas forzadas también cambian lo generado: sin entrar en la clave,
 * editar exec_seeds.json dejaba el sello "al día" y la prueba releía unidades
 * sin los bloques nuevos (medido: 106 ms de recompilación y el mismo UNDEF). */
try { seedKey = fs.readFileSync(path.join(__dirname, "exec_seeds.json"), "utf8"); } catch (e) { seedKey = "-"; }
/* El propio generador entra en la clave: el sello anterior solo miraba ROM+tope,
 * así que editar la LÓGICA de emisión (p.ej. tope de clones, formato del master)
 * no invalidaba nada y el smoke releía unidades viejas creyendo que estaba al día. */
const genKey = ["recompiler.js", "arm.js"].map(f => fs.readFileSync(path.join(__dirname, f))).map(b => crypto.createHash("sha1").update(b).digest("hex")).join("|");
const romKey = crypto.createHash("sha1").update(rom).update(`|${maxBlocks}`).update(`|${relocKey}`).update(`|${seedKey}`).update(`|${genKey}`).digest("hex");
try {
  const st = JSON.parse(fs.readFileSync(stampFile, "utf8"));
  if (st.key === romKey) {
    const tienen = fs.readdirSync(unitsDirEarly).filter(f => f.endsWith(".c")).sort();
    const esperados = [...st.files].sort();
    if (tienen.length === esperados.length && tienen.every((f, i) => f === esperados[i])) {
      console.error(`[recomp] ROM: ${romPath} (${rom.length} bytes)`);
      console.error(`[recomp] Unidades al día — omito la generación (${st.files.length} ficheros)`);
      console.error(`[recomp] Bloques: ${st.blocks} (límite ${maxBlocks})`);
      console.error(`[recomp] Instrucciones emitidas: ${st.ninstr}`);
      process.exit(0);
    }
  }
} catch (e) { /* sin sello o ilegible: genera normal */ }

console.error(`[recomp] ROM: ${romPath} (${rom.length} bytes)`);
console.error(`[recomp] Titulo: ${rom.slice(0xA0, 0xAC).toString("ascii").trim()}`);
console.error(`[recomp] Game code: ${rom.slice(0xAC, 0xB0).toString("ascii")}`);

const ROM_BASE = 0x08000000;
const romU32 = (off) => rom.length >= off + 4 ? rom.readUInt32LE(off) : 0xFFFFFFFF;
const romU16 = (off) => rom.length >= off + 2 ? rom.readUInt16LE(off) : 0xFFFF;
const inRom = (off) => off >= 0 && off + 2 <= rom.length;

// ---------------------------------------------------------------------------
// 2. ENTRY POINT (branch inicial del header)
// ---------------------------------------------------------------------------

const entryInstr = romU32(0);
let imm24 = entryInstr & 0x00ffffff;
if (imm24 & 0x800000) imm24 |= 0xff000000;
const entryTarget = ((ROM_BASE + 8) + (imm24 << 2)) >>> 0;
console.error(`[recomp] Entry: 0x${entryTarget.toString(16)} (offset 0x${(entryTarget - ROM_BASE).toString(16)})`);

function sext(v, bits) { const m = 1 << (bits - 1); return ((v & (m - 1)) - (v & m)) | 0; }

// ---------------------------------------------------------------------------
// 3. ANÁLISIS DE FLUJO POR BLOQUE
// ---------------------------------------------------------------------------
// Para cada instrucción se devuelve: {succ: [targets estáticos], term:
// "uncond" | "cond" | "dyn" | null}. "uncond"/"dyn" terminan el bloque.

function armFlow(instr, addr) {
  const cond = (instr >> 28) & 0xf;
  const AL = cond === 0xe;
  // B / BL
  if ((instr & 0x0e000000) === 0x0a000000) {
    let off = (instr & 0x00ffffff) << 2;
    if (off & 0x02000000) off |= 0xfc000000;
    const target = (addr + 8 + off) >>> 0;
    if (AL) return { term: "uncond", succ: [target] };
    return { term: null, succ: [target] };            // condicional: continúa y añade destino
  }
  // BX Rm (AL: siempre salta — destino indirecto)
  if ((instr & 0x0ffffff0) === 0x012fff10 && AL) return { term: "dyn", succ: [] };
  // LDR con Rd=15 (AL): salto indirecto
  if ((instr & 0x0c000000) === 0x04000000 && ((instr >> 12) & 0xf) === 15 && AL) return { term: "dyn", succ: [] };
  // LDM AL con PC en lista: salto indirecto
  if ((instr & 0x0e000000) === 0x08000000 && ((instr >> 20) & 1) && (instr & (1 << 15)) && AL) return { term: "dyn", succ: [] };
  // Data proc AL con Rd=15 (no test): escribe PC → salto indirecto
  if ((instr & 0x0c000000) === 0x00000000 && ((instr >> 12) & 0xf) === 15) {
    const op = (instr >> 21) & 0xf;
    if (!(op >= 8 && op <= 11) && AL) return { term: "dyn", succ: [] };
  }
  return { term: null, succ: [] };
}

function thumbFlow(half, next) {
  const h = half;
  if ((h & 0xF800) === 0xF000) {                      // BL (par)
    if (next != null && (next & 0xF800) === 0xF800) {
      return { term: "uncond", pair: true, target: (t) => {
        const off = ((sext(h & 0x7ff, 11) << 12) + ((next & 0x7ff) << 1)) | 0;
        return (t + 4 + off) >>> 0;
      } };
    }
    return { term: null, pair: false };
  }
  if ((h & 0xF000) === 0xD000) {                      // B{cond} / SWI
    const cond = (h >> 8) & 0xf;
    if (cond === 0xf) return { term: null };          // SWI: continúa tras el handler
    if (cond === 0xe) return { term: null };          // indefinido: seguir al traductor
    return { term: null, target: (t) => (t + 4 + (sext(h & 0xff, 8) << 1)) >>> 0 };
  }
  if ((h & 0xF800) === 0xE000) {                      // B
    return { term: "uncond", target: (t) => (t + 4 + (sext(h & 0x7ff, 11) << 1)) >>> 0 };
  }
  if ((h & 0xFC00) === 0x4400 && ((h >> 8) & 3) === 3 && ((h >> 7) & 1) === 0)
    return { term: "dyn" };                            // BX (AL siempre)
  if ((h & 0xF600) === 0xB400 && ((h >> 11) & 1) === 1 && ((h >> 8) & 1) === 1)
    return { term: "dyn" };                            // POP {pc}
  return { term: null };
}

// ---------------------------------------------------------------------------
// 4. BFS DE BLOQUES
// ---------------------------------------------------------------------------

const MAX_INSTR_PER_BLOCK = 400;   // Bloques de datos "traducibles" terminan aquí
const blocks = [];                    // {key, addr, thumb, lines, ncalls}
const visited = new Set();            // keys
const discarded = new Set();          // trayectorias que no dieron bloque (no re-lifrar)

// (los objetivos de rama se recogen durante el propio BFS, ver branchTargets abajo)

// Objetivos de rama descubiertos por el propio BFS (claves, con su bit T). No
// se adivina ARM/Thumb en un pre-pase: se usan los destinos que el traductor ya
// calcula, que son exactos.
const branchTargets = new Set();
const keyAt = (addr, isThumb) => (((addr >>> 0) & ~1) | (isThumb ? 1 : 0)) >>> 0;
const ninstrOf = (ls) => ls.filter(l => l.trim().startsWith("/* 0x")).length;

// BFS iterativo (evita desbordar la pila de JS en grafos grandes).
function buildBlockTop(addr, thumb, queue) {
  const key = ((addr & ~1) | (thumb ? 1 : 0)) >>> 0;
  if (visited.has(key) || discarded.has(key)) return;
  visited.add(key);
  const lines = [];
  let a = addr >>> 0;
  /* Paridad: la PC de una instrucción Thumb es PAR — el bit 0 de la clave es solo
   * el estado T. Pasar `addr|1` al traductor descoloca medio word todos los BL de 32
   * bits (el BL de 0x8000226 se ensamblaba con el cmp de 0x800022a y calculaba un
   * destino una instrucción fuera de sitio: regresión medida en boot_test).
   * El SWI recibe la PC par, que es exactamente lo que el BIOS devuelve. */
  let n = 0, succs = [];
  let term = false;
  /* `visited` se comprometía al entrar, pero hay tres caminos que ABANDONAN el
   * bloque sin emitirlo (líneas vacías, o data que choca contra el tope sin rama).
   * Al quedarse las direcciones marcadas, las cayados de esas trayectorias — p.ej.
   * el `BX LR` al que el BIOS devuelve un SWI — nunca llegaban a ser inicio de
   * bloque: agujeros silenciosos. Ahora lo visitado es local y solo se publica si
   * el bloque existe; lo descartado va a su propio conjunto, para no re-liftarlo. */
  const seenLocal = new Set();
  /* Idiom de llamada ARM: `PUSH{LR}; ADD/MOV Rd,PC; BX Rm` construye el enlace en
   * un registro y el callee devuelve a la instrucción tras el BX. Solo entonces el
   * fallthrough del terminador dinámico es punto de retorno y debe sembrarse.
   * `linkRegs` registra los destinos de DP que usan PC como fuente (ADD Rd,PC#imm,
   * MOV Rd,PC, ...). Sembrar sin esta condición levantaba pools de literales como
   * bloques basura de ~140 `STM` condicionales: +16 MB de C, unidades monstruo y
   * un crash de ISel en clang -O2 (medido en u035.c/gbb_73441, 2026-10-20). */
  const linkRegs = new Set();
  /* Corte en objetivos de rama: un `b`/`bne`/`bl` puede apuntar a una dirección que
   * cae EN MEDIO del bloque que se está levantando (medido en boot_test: el lazo
   * `bne 0x224` apunta dentro del bloque que empieza en 0x220 y termina en el `bl`).
   * Al volver por la rama, el dispatcher pide la clave 0x225, que no existe, y para.
   * Si la instrucción siguiente ya es destino de alguna rama, se corta aquí y ese
   * destino se siembra como bloque propio. `branchTargets` se llena en un pre-pase. */
  const nextIsTarget = () => branchTargets.has(((a | (thumb ? 1 : 0)) >>> 0));
  while (n < MAX_INSTR_PER_BLOCK && blocks.length < maxBlocks) {
    const off = a - ROM_BASE;
    if (!inRom(off) || seenLocal.has(a >>> 0)) break;
    /* Corte en objetivo de rama: si la instrucción que VAMOS a leer es destino de
     * alguna rama conocida, ahí debe empezar un bloque propio. Sin esto el lazo
     * `bne 0x224` (dentro del bloque 0x220..0x226 de boot_test) hace que al volver
     * por la rama el dispatcher pida 0x225, que no existe, y pare con UNDEF. */
    if (n > 0 && branchTargets.has(keyAt(a, thumb))) break;
    seenLocal.add(a >>> 0);
    if (thumb) {
      const half = romU16(off);
      let next = null;
      if ((half & 0xF800) === 0xF000 && inRom(off + 2)) next = romU16(off + 2);
      const asm = disasmThumb(half, a, next);
      const c = translateThumb(half, a, next);
      if (c === null) { lines.push(`  /* (dato) 0x${(half >>> 0).toString(16)} */`); break; }
      lines.push(`  /* 0x${a.toString(16)}: ${asm} */`);
      lines.push(`  ${c.replace(/goto gba_dispatch;/g, "return;")}`);
      const fl = thumbFlow(half, next);
      if (fl && typeof fl.target === "function") {
        const t = fl.target(a) >>> 0;
        if (t >= ROM_BASE && inRom(t - ROM_BASE)) succs.push({ addr: t & ~1, thumb: true });   // BL/B inmediatos Thumb conservan estado
      }
      const adv = fl.pair ? 4 : 2;
      a = (a + adv) >>> 0;
      // BL: el punto de retorno es el LR que pone la traducción (target|1 para
      // BL a ARM, addr+4 para BL a Thumb), no necesariamente addr+4.
      if (fl.pair && fl.term === "uncond") succs.push({ addr: a, thumb: true });
      if (fl.term) { term = true; break; }
    } else {
      if (off + 4 > rom.length) break;
      const instr = romU32(off) >>> 0;
      const asm = disasmARM(instr, a);
      const c = translateARM(instr, a);
      if (c === null) { lines.push(`  /* (dato) 0x${instr.toString(16)} */`); break; }
      lines.push(`  /* 0x${a.toString(16)}: ${asm} */`);
      /* ARM: R15 en ejecución = dirección de instrucción + 8 (pipeline) */
      lines.push(`  R[15] = 0x${((a + 8) >>> 0).toString(16)}u;`);
      lines.push(`  ${c.replace(/goto gba_dispatch;/g, "return;")}`);
      const fl = armFlow(instr, a);
      for (const t of fl.succ) if (t >= ROM_BASE && inRom(t - ROM_BASE)) succs.push({ addr: t & ~1, thumb: (t & 1) === 1 });
      // BL AL: el punto de retorno (instr+4) es inicio de bloque verosímil (LR)
      if ((instr & 0x0e000000) === 0x0a000000 && ((instr >> 24) & 1) && ((instr >> 28) & 0xf) === 0xe)
        succs.push({ addr: (a + 4) >>> 0, thumb: false });
      /* Registro de enlaces: data-proc (no-test) que usa PC como fuente y escribe
       * un registro ≠ PC → `MOV R14,PC`, `ADD R14,PC,#0`, `ADD Rd,PC,#imm`... */
      {
        const rd = (instr >> 12) & 0xf;
        if ((instr & 0x0c000000) === 0x00000000 && rd !== 15) {
          const op = (instr >> 21) & 0xf;
          if (op < 8 || op > 11) {
            const I = (instr >> 25) & 1;
            const rn = (instr >> 16) & 0xf;
            const rm = instr & 0xf;
            if (I && rn === 15) linkRegs.add(rd);
            else if (!I && rm === 15 && ((instr >> 7) & 0x1f) === 0) linkRegs.add(rd);
          }
        }
      }
      a = (a + 4) >>> 0;
      /* Terminador dinámico ARM: sembrar la caída SOLO para `BX Rm` cuando el
       * bloque construyó el enlace que el callee devolverá aquí (linkRegs toca
       * R14 o el propio Rm). `BX LR` final de función NO siembra: su caída suele
       * ser el pool de literales (basura asegurada); a ese retorno ya lo levanta
       * el sitio de `bl`/`ADD LR,PC` del llamante. LDR→PC / LDM{PC} / MOVS PC
       * tampoco: son saltos o retornos, nunca continúan. */
      if (fl.term === "dyn" && (instr & 0x0ffffff0) === 0x012fff10 && ((instr >> 28) & 0xf) === 0xe) {
        const rm = instr & 0xf;
        if (linkRegs.has(14) || linkRegs.has(rm)) succs.push({ addr: a, thumb: false });
      }
      if (fl.term) { term = true; break; }
    }
    n++;
  }
  /* Caída de bloque cortado (bug (41), medido con FireRed ejecutado): si el
   * while sale por corte en branchTarget / tope de ROM SIN terminador, el C
   * devolvía con R[15] == última instrucción ejecutada (ARM: valor pipeline
   * a+8; Thumb: ni se tocaba) → el dispatcher pedía la MISMA clave → autobucle
   * infinito invisible hasta que el juego ejecutó un bloque cortado (spin de
   * IntrMain llamando al lector de VCOUNT en 0x08000afe). Consecuencia del
   * fix: todo bloque sin terminador emite `R[15] = siguiente;` y su sucesor.
   * Y los bloques que empiezan/terminan en (dato) se DESCARTAN: antes se
   * emitían con la línea de comentario como único contenido, que es justo la
   * «clave (dato) vacía ejecutada en bucle» documentada el 2026-10-20. */
  const ninstrReal = ninstrOf(lines);
  if (lines.length === 0 || ninstrReal === 0) { discarded.add(key); return; }  // (dato) puro: la clave NO debe existir (UNDEF honesto, no bucle)
  if (!term && n >= MAX_INSTR_PER_BLOCK) { discarded.add(key); return; }
  if (!term && inRom((a >>> 0) - ROM_BASE)) {
    lines.push(`  R[15] = 0x${(a >>> 0).toString(16)}u;`);
    lines.push(`  return;`);
    succs.push({ addr: a >>> 0, thumb });
  }
  blocks.push({ key, lines, ninstr: Math.max(n, 1), succs });
  for (const sb of succs) {
    const k = keyAt(sb.addr, sb.thumb);
    branchTargets.add(k);
    if (!visited.has(k)) queue.push(sb);
  }
}

// Fase A: alcanzables estáticos desde el entry.
// BFS con sucesores insertados justo detrás del nodo actual: se agota primero
// el grafo de llamadas cercano al entry y luego las semillas de punteros, en
// orden de ROM (el código de arranque está al principio).
function drain(queue) {
  for (let head = 0; head < queue.length && blocks.length < maxBlocks; ) {
    const s = queue[head++];
    const local = [];
    buildBlockTop(s.addr, s.thumb, local);
    if (local.length) queue.splice(head, 0, ...local);
  }
}
// Fase A2: semillas FORZADAS, leídas de tools/exec_seeds.json.
// Con ROMs de 16 MB el BFS agota el tope de bloques antes de llegar a funciones
// que sí se ejecutan (medido: con 6000 bloques la segunda semilla se comía todo
// el presupuesto y la tercera nunca se visitaba). Por eso van en la MISMA cola
// que el entry, no drenadas de una en una.
{
  let forced = [];
  try { forced = JSON.parse(fs.readFileSync(path.join(__dirname, "exec_seeds.json"), "utf8")); }
  catch (e) { /* sin fichero: sólo el entry */ }
  const top = [{ addr: entryTarget & ~1, thumb: false }];
  for (const s of forced) {
    const raw = (s && typeof s === "object") ? s.addr : s;
    const a = typeof raw === "number" ? raw : parseInt(raw, 16);
    if (!(a >>> 0)) continue;
    const t = (s && typeof s === "object" && s.thumb !== undefined) ? !!s.thumb : (a & 1) === 1;
    top.push({ addr: a & ~1, thumb: t });
  }
  if (top.length > 1) console.error(`[recomp] semillas forzadas: ${top.length - 1}`);
  drain(top);
}

// Fase B: sembrado conservador — todo word del ROM que parezca puntero a
// código (impar=Thumb alineado a 2, par=ARM alineado a 4). Las entradas de
// dato que resulten no forman bloque (el traductor aborta en "(dato)").
{
  const seeds = [];
  for (let off = 0; off + 4 <= rom.length; off += 4) {
    const w = rom.readUInt32LE(off);
    if (w >= ROM_BASE && w < ROM_BASE + rom.length) {
      /* Solo palabras alineadas: leer punteros con acceso desalineado convierte
       * los segundos halfwords de un BL Thumb en pseudo-punteros. Medido en
       * FireRed: el BL de 0x080003ac se parte en 0x081e3bf0+2, y sus bytes
       * b5 47 (un `BX LR`) se leen como 0x080003a5 → se crea una clave Thumb
       * desalineada cuyo bloque es (dato) vacío: el dispatcher la ejecuta en
       * bucle infinito sin ejecutar nada (pantalla negra con UNDEF=0). */
      if (w & 1) {
        const t = (w & ~1) >>> 0;
        if (((t - ROM_BASE) & 1) === 0) seeds.push({ addr: t, thumb: true });
      } else if (((w - ROM_BASE) & 3) === 0) seeds.push({ addr: w >>> 0, thumb: false });
    }
  }
  console.error(`[recomp] semillas de punteros: ${seeds.length}`);
  drain(seeds);
}

// ---------------------------------------------------------------------------
// 4b. RELOCACIONES ROM → IWRAM declaradas
//
// Los ROM comerciales se copian a sí mismos rutinas a IWRAM durante el arranque
// (FireRed: IntrMain en 0x03003540 ← 0x081e9f98) y luego ejecutan desde allí.
// El BFS solo levanta la imagen del ROM, así que esas direcciones no tienen
// bloque y el dispatcher para con UNDEF=1. Decodificar estáticamente la tabla de
// copias de cada juego no escala (FireRed la recorre con un bucle Thumb cuyo
// tamaño no está en un campo legible), así que el mapeo se DECLARA en
// tools/iwram_relocs.json, obtenido observando las escrituras reales del runtime
// (trazas 0x0B/0x2A/0x2C/0x2D de gba_runtime.c + tools/tests/iw_parse.js).
//
// No se vuelve a analizar el código: se CLONA el bloque ya levantado con la
// clave de IWRAM. Es correcto porque las rutinas copiadas son PIC — las ramas
// son relativas, así que el bloque clonado apunta a otros bloques clonados con la
// misma delta — y los literales los lee el clon por PC absoluto, es decir el
// pool del ROM. Eso es exactamente lo que no sirve cuando el juego copia también
// el pool: en ese caso el clon debe re-liftarse desde la memoria en runtime.
// ---------------------------------------------------------------------------
{
  const mapFile = path.join(__dirname, "iwram_relocs.json");
  let relocs = [];
  try { relocs = JSON.parse(fs.readFileSync(mapFile, "utf8")); }
  catch (e) { console.error(`[recomp] sin relocaciones IWRAM (${mapFile} ausente o ilegible)`); }
  /* Las direcciones se declaran como strings hex porque JSON no admite literales
   * 0x..., y escribirlas en decimal a mano ya produjo dos relocaciones apuntando
   * a 0x030045xx en vez de 0x030035xx sin que nada lo avisara. */
  relocs = relocs.map(r => ({
    rom: parseInt(r.rom, 16) >>> 0,
    iwram: parseInt(r.iwram, 16) >>> 0,
    len: r.len === undefined ? 0x1000 : parseInt(r.len, 16),
    thumb: !!r.thumb
  }));
  const byKey = new Map();
  for (const b of blocks) byKey.set(b.key, b);
  const bySrc = new Map();
  for (const b of blocks) {
    const addr = b.key & ~1, t = b.key & 1;
    for (const r of relocs) {
      if (r.thumb !== !!t) continue;
      if (addr >= r.rom && addr < r.rom + (r.len || 0x1000)) { bySrc.set(`${t}@${addr}`, r); break; }
    }
  }
  let added = 0, clashed = 0;
  const clones = [];
  /* Presupuesto PROPIO para los clones: el BFS se come el tope de bloques entero
   * (100000 en FireRed), así que reutilizar maxBlocks aquí no clonaba nada. */
  const cloneCap = Math.max(2048, Math.floor(maxBlocks * 0.2));
  for (const [id, r] of bySrc) {
    if (added >= cloneCap) break;
    const [tStr, addrStr] = id.split("@");
    const b = byKey.get((parseInt(addrStr, 10) & ~1) | (tStr === "1" ? 1 : 0));
    if (!b) continue;
    const newKey = ((r.iwram + (b.key & ~1) - r.rom) | (b.key & 1)) >>> 0;
    if (visited.has(newKey)) { clashed++; continue; }
    visited.add(newKey);
    /* El C emitido lleva direcciones ABSOLUTAS de ROM (R[15] = 0x8000374u por
     * instrucción ARM, y destinos de ramas). Copiar las líneas tal cual dejaba
     * los saltos internos del clon apuntando a la ROM — y a mitad de bloque, sin
     * clave, el dispatcher paraba. Remapeo todo address-instrumento que caiga
     * dentro de la región fuente. Los literales fuera de la región se leen por
     * PC absoluto, o sea ROM, que sigue accesible. */
    const delta = r.iwram - r.rom;
    const lines = b.lines.map(L => L.replace(/0x([0-9a-f]{1,8})u\b/g, (m0, h) => {
      const v = parseInt(h, 16) >>> 0;
      if (v & 0xF0000000) return m0;
      const t = v & ~1;
      return (t >= r.rom && t < r.rom + (r.len || 0x1000))
        ? "0x" + ((v + delta) >>> 0).toString(16) + "u" : m0;
    }));
    clones.push({ from: b.key, to: newKey });
    blocks.push({ key: newKey, lines, ninstr: b.ninstr, succs: b.succs, aliasOf: b.key });
    added++;
  }
  if (relocs.length) {
    console.error(`[recomp] relocaciones IWRAM declaradas: ${relocs.length} → bloques clonados ${added} (colisiones ${clashed})`);
    for (const c of clones.slice(0, 8)) console.error(`[recomp]   0x${c.from.toString(16)} → 0x${c.to.toString(16)}`);
  }
}

// ---------------------------------------------------------------------------
// 5. EMISIÓN DEL C GENERADO — por UNIDADES (build incremental)
//    units/uXXX.c  : funciones de bloque (símbolos globales gbb_N)
//    units/master.c: estado CPU + tabla de bloques + dispatcher + arranque
//    Así clang solo recompila las unidades afectadas por un cambio.
// ---------------------------------------------------------------------------

const UNIT_BLOCKS = 2048;
const unitsDir = unitsDirEarly;
fs.mkdirSync(unitsDir, { recursive: true });

/* Escribir solo lo que cambia. Antes se borraba el directorio y se reescribían
 * los ~215 MB en cada pasada (I/O + caché de páginas sucia). Hace falta PODAR a
 * la vez: si quedan .c de una generación anterior con más bloques, definen
 * gbb_* duplicados y el enlazado revienta — por eso existía el rmSync. */
const generados = new Set();
function writeIfChanged(name, text) {
  const p = path.join(unitsDir, name);
  generados.add(name);
  const buf = Buffer.from(text);
  let old = null;
  try { old = fs.readFileSync(p); } catch (e) { /* no existe: escribe */ }
  if (old && old.equals(buf)) return;      // idéntico → no tocar el fichero
  fs.writeFileSync(p, buf);
}

const nUnits = Math.max(1, Math.ceil(blocks.length / UNIT_BLOCKS));
for (let u = 0; u < nUnits; u++) {
  const lines = [];
  lines.push(`/* generado por recompiler.js — unidad ${u} — NO editar */`);
  lines.push(`#include "gba_runtime.h"`);
  const end = Math.min(blocks.length, (u + 1) * UNIT_BLOCKS);
  for (let i = u * UNIT_BLOCKS; i < end; i++) {
    const b = blocks[i];
    lines.push(`void gbb_${i}(void) {`);
    lines.push(...b.lines);
    lines.push(`  return;`);
    lines.push(`}`);
  }
  writeIfChanged(`u${String(u).padStart(3, "0")}.c`, lines.join("\n"));
}

const m = [];
m.push(`/* generado por recompiler.js — master — NO editar */`);
m.push(`/* ROM: ${path.basename(romPath)} — entry 0x${entryTarget.toString(16)} — ${blocks.length} bloques */`);
m.push(`#include "gba_runtime.h"`);
m.push(``);
m.push(`uint32_t R[16];`);
m.push(`uint32_t CPSR;`);
m.push(`uint32_t gba_cycles = 0;`);
m.push(`uint32_t gba_blocks_run = 0;`);
m.push(`uint32_t gba_undef_blocks = 0;`);
m.push(`uint32_t gba_running = 0;`);
m.push(`uint32_t gba_last_key = 0;`);
m.push(``);
for (let i = 0; i < blocks.length; i++) m.push(`extern void gbb_${i}(void);`);
m.push(``);

// tabla ordenada por clave (búsqueda binaria)
const sorted = blocks.map((b, i) => ({ key: b.key, i })).sort((a, b) => (a.key - b.key) || (a.i - b.i));
m.push(`typedef struct { uint32_t key; void (*fn)(void); uint32_t cycles; } gba_block_t;`);
m.push(`static const gba_block_t gba_blocks[] = {`);
for (const s of sorted) {
  const b = blocks[s.i];
  // estimación de ciclos: ARM ~1.3 por instr, Thumb ~1.2 (redondeo a entero)
  const cyc = Math.max(1, Math.round(b.ninstr * (((b.key & 1)) ? 1.2 : 1.3)));
  m.push(`  { 0x${(b.key >>> 0).toString(16)}u, gbb_${s.i}, ${cyc}u },`);
}
m.push(`};`);
m.push(`#define GBA_NBLOCKS (sizeof(gba_blocks)/sizeof(gba_blocks[0]))`);
m.push(``);
m.push(`static const gba_block_t* gba_find_block(uint32_t key) {`);
m.push(`  unsigned long lo = 0, hi = GBA_NBLOCKS;`);
m.push(`  while (lo < hi) {`);
m.push(`    unsigned long mid = lo + (hi - lo) / 2;`);
m.push(`    if (gba_blocks[mid].key < key) lo = mid + 1;`);
m.push(`    else if (gba_blocks[mid].key > key) hi = mid;`);
m.push(`    else return &gba_blocks[mid];`);
m.push(`  }`);
m.push(`  return 0;`);
m.push(`}`);
m.push(``);
m.push(`/* Ejecuta hasta quantum de ciclos/bloques; devuelve al final de frame. */`);
m.push(`void gba_exec_quantum(void) {`);
m.push(`  for (;;) {`);
m.push(`    uint32_t key = ((R[15] & ~1u) | ((CPSR & CPSR_T) ? 1u : 0u));`);
m.push(`    /* La IRQ se toma SOLO en frontera de bloque: la instrucción pendiente */`);
m.push(`    /* es inicio de bloque y su clave existe por construcción. */`);
m.push(`    if (gba_irq_due) { gba_irq_due = 0u; gba_check_irq();`);
m.push(`      key = ((R[15] & ~1u) | ((CPSR & CPSR_T) ? 1u : 0u)); }`);
m.push(`    const gba_block_t* b = gba_find_block(key);`);
m.push(`    if (!b && gba_intr_dispatch_guard(key)) { gba_blocks_run++; gba_cycles += 1u; gba_hw_advance(1u); continue; }`);
m.push(`    if (!b) { gba_undef_blocks++;`);
m.push(`#ifdef GBA_TRACE`);
m.push(`      { extern uint32_t gba_trace_prev_key; extern uint32_t gba_trace_swi_last;`);
m.push(`        gba_dbg_trace(0x55000000u | (key & 0x00FFFFFFu), gba_trace_prev_key);`);
m.push(`        gba_dbg_trace(0x56000000u | ((gba_rw(0x03007FFC) >> 8) & 0x00FFFFFFu), gba_trace_swi_last);`);
m.push(`        gba_dbg_trace(0x54000000u | (gba_rh(0x04000202) & 0xFFFFu), gba_rh(0x04000200) | ((CPSR & 0x1Fu) << 16)); }`);
m.push(`#endif`);
m.push(`      gba_running = 0; return; }`);
m.push(`#ifdef GBA_TRACE`);
m.push(`    { extern uint32_t gba_trace_prev_key; extern uint32_t gba_xring[][2]; extern uint32_t gba_xring_i;`);
m.push(`      gba_xring[gba_xring_i % 16u][0] = gba_trace_prev_key;`);
m.push(`      gba_xring[gba_xring_i % 16u][1] = key; gba_xring_i++;`);
m.push(`      gba_trace_prev_key = key; }`);
m.push(`#endif`);
m.push(`    gba_last_key = key;`);
m.push(`    if (key == GBA_BIOS_RETURN_KEY) { gba_bios_swi_return(); gba_blocks_run++; gba_cycles += 1u; gba_hw_advance(1u); return; }`);
m.push(`    /* Retorno del IntrMain del juego al thunk BIOS (rom 0x138, GBATEK verbatim):`);
m.push(`     * el dispatcher lo intercepta como clave centinela y hace el ldmfd+subs. */`);
m.push(`    if (key == 0x00000138u || key == 0x00000139u) { gba_irq_exit(); gba_blocks_run++; gba_cycles += 1u; gba_hw_advance(1u); continue; }`);
m.push(`#ifdef GBA_TRACE`);
m.push(`    gba_boot_trace(key, gba_blocks_run);`);
m.push(`#endif`);
m.push(`    b->fn();`);
m.push(`    /* Re-arranque pedido por SoftReset: se comprueba tras el bloque porque`);
m.push(`     * el BIOS no devuelve tras SoftReset (SWI 0; envoltorio BX LR) y ese BX no`);
m.push(`     * debe ejecutarse con R14 borrado por el reset. */`);
m.push(`    if (gba_reset_requested) { gba_reset_requested = 0u; gba_recomp_start(); continue; }`);
m.push(`#ifdef GBA_TRACE`);
m.push(`    if (gba_blocks_run < 6u) gba_dbg_trace(0x51000000u | ((R[15] >> 8) & 0x00FFFFFFu), R[15] | (((CPSR >> 5) & 1u) << 4));`);
m.push(`#endif`);
m.push(`    gba_blocks_run++;`);
m.push(`#ifdef GBA_TRACE`);
m.push(`    if ((gba_blocks_run % 50000u) == 0) gba_dbg_trace(R[15], gba_cycles);`);
m.push(`#endif`);
m.push(`    gba_cycles += b->cycles;`);
m.push(`    gba_hw_advance(b->cycles);`);
m.push(`    if (gba_cycles >= 280896u) { gba_cycles -= 280896u; gba_hw_vblank(); return; }`);
m.push(`  }`);
m.push(`}`);
m.push(``);
m.push(`/* Arranque del código recompilado (equivalente al post-boot del BIOS). */`);
m.push(`void gba_recomp_start(void) {`);
m.push(`  CPSR = 0xD3;          /* modo SVC, IRQ/FIQ enmascarados */`);
m.push(`  R[13] = 0x03007F00;   /* SP SVC en IWRAM */`);
m.push(`  R[14] = 0;`);
m.push(`  R[15] = 0x${entryTarget.toString(16)};`);
m.push(`  CPSR &= ~CPSR_T;      /* el entry arranca en ARM */`);
m.push(`  gba_running = 1;`);
m.push(`}`);
m.push(``);
m.push(`void gba_run_recompiled(void) {`);
m.push(`  if (!gba_running) return;`);
m.push(`  gba_exec_quantum();`);
m.push(`}`);
m.push(``);
m.push(`/* SWI 0x00 SoftReset: volver al entry como hace el BIOS */`);
m.push(`void gba_recomp_restart_entry(void) {`);
m.push(`  gba_recomp_start();`);
m.push(`}`);
m.push(``);

writeIfChanged("master.c", m.join("\n"));

/* podar los .c que ya no corresponden a esta generación */
let podados = 0;
for (const f of fs.readdirSync(unitsDir)) {
  if (!f.endsWith(".c") || generados.has(f)) continue;
  fs.unlinkSync(path.join(unitsDir, f));
  podados++;
}
const ninstr = blocks.reduce((a, b) => a + b.ninstr, 0);
fs.writeFileSync(stampFile, JSON.stringify({
  key: romKey, rom: path.basename(romPath), maxBlocks,
  blocks: blocks.length, ninstr, files: [...generados].sort(),
}));
console.error(`[recomp] Unidades C generadas: ${unitsDir} (${nUnits} + master)` + (podados ? ` — ${podados} obsoletas podadas` : ""));
console.error(`[recomp] Bloques: ${blocks.length} (límite ${maxBlocks})`);
console.error(`[recomp] Instrucciones emitidas: ${ninstr}`);
