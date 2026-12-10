/*
 * ccache.js — Compilación paralela de las unidades generadas con CACHÉ
 * COMPARTIDA entre las pruebas offline (boot_test.js y rom_smoke.js).
 *
 * Por qué existe: boot_test.js compilaba las 50 unidades (215 MB de C) en una
 * sola invocación serial de clang, sin caché, mientras rom_smoke.js las
 * compilaba en paralelo. Cada pasada de una prueba repetía el trabajo de la
 * otra y ninguna reutilizaba nada.
 *
 * Caché: obj/<flagsid>/<nombre>.<hashcontenido>.o
 *   - flagsid  → cada juego de flags tiene su espacio (-O0 y -O1 no se pisán).
 *   - el .o se nombra por el hash del CONTENIDO: las unidades se regeneran con
 *     un ROM distinto según la prueba (boot_test usa synth.gba, rom_smoke el ROM
 *     real) y comparten ruta; con nombres fijos se sobreescribirían y cada
 *     cambio de prueba volvería a compilar todo.
 *
 * Concurrencia: en vez de Start-Job de PowerShell (que arranca un runspace de
 * powershell.exe por fichero — ~50 procesos extra, RAM y CPU puros de
 * framework) se spawna clang directamente desde node con un pool de N workers.
 *
 * Uso como CLI (los scripts de prueba la lanzan con spawnSync para seguir
 * siendo síncronos):
 *   node tools/tests/ccache.js --srcs <fichero con una ruta por línea> [--flags <fichero>]
 */
"use strict";

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { spawn } = require("child_process");
const eco = require("../eco.js");
const chrono = require("../chrono.js");

const DIR = __dirname;
const ROOT = path.join(DIR, "..", "..");
const CLANG = process.env.CLANG ||
    "C:\\Users\\leoni\\Android\\Sdk\\ndk\\26.1.10909125\\toolchains\\llvm\\prebuilt\\windows-x86_64\\bin\\clang.exe";
const OPS = path.join(ROOT, "android", "cpp");

/* Flags de compilación (-c) por defecto para las pruebas. Deben coincidir con
 * las del enlazado posterior (-static -ffreestanding). Cada juego de flags
 * vive en su propio subdirectorio de caché (obj/<flagsid>), así que -O0 y -O1
 * conviven sin pisarse ni invalidarse entre sí.
 *
 * -O2 por defecto: es el MISMO nivel que el APK (compile_units.ps1), así que lo
 * que se valida aquí es lo que corre en dispositivo.
 *
 * -mstrict-align: el harness corre en EL1 con el MMU apagado, y con el MMU fuera
 * un acceso de 64 bits desalineado es un ALIGNMENT FAULT (data abort → cae en la
 * tabla de vectores, PC=0x200, bucle infinito). Con esto clang no los emite. En
 * Android el MMU está activo y esos accesos serían legales: la restricción hace
 * el binario de prueba más conservador, nunca distinto en comportamiento. */
function compileFlags() {
    const o = /^O[0-3sz]$/i.test(process.env.GBA2APK_TEST_O || "")
        ? "-" + process.env.GBA2APK_TEST_O.toLowerCase() : "-O2";
    const f = [
        "--target=aarch64-linux-android24", "-static", "-ffreestanding", o,
        "-fno-strict-aliasing", "-mstrict-align", "-DGBA_NO_FILE", `-I${OPS}`,
    ];
    /* GBA2APK_TRACE=1 reactiva las trazas del dispatcher: sin ellas un QEMU
     * colgado no dice nada en pantalla. Es un espacio de caché aparte. */
    if (/^(1|on|true|yes)$/i.test(process.env.GBA2APK_TRACE || "")) f.push("-DGBA_TRACE");
    /* Flags extra para las FUENTES BARATAS (smoke.c, gba_runtime.c) sin tocar el
     * template de recompiler.js: cambiar master.c recompila los 215 MB de unidades,
     * cambiar gba_runtime.c cuesta ~1,4 s. Con esto la depuración puede definir su
     * propio espacio de flags y reutilizar las unidades ya compiladas.
     * Ej: GBA2APK_TEST_FLAGS="-DGBA_TRACE -DGBA_TRACE_UNITS" */
    for (const x of (process.env.GBA2APK_TEST_FLAGS || "").split(/\s+/)) if (x) f.push(x);
    return f;
}

const OBJ_ROOT = path.join(DIR, "obj");

function md5(buf) { return crypto.createHash("md5").update(buf).digest("hex"); }

function flagsId(flags) { return md5(Buffer.from(flags.join("\n"))).slice(0, 8); }

function spawnClang(src, obj, flags) {
    return new Promise((resolve) => {
        const p = spawn(CLANG, [...flags, "-c", src, "-o", obj], { stdio: ["ignore", "pipe", "pipe"] });
        let err = "";
        p.stderr.on("data", d => { err += d; });
        p.on("close", code => resolve({ code, err: err.slice(0, 4000) }));
        p.on("error", e => resolve({ code: -1, err: String(e) }));
    });
}

/* Compila todas las fuentes y devuelve las rutas de los .o. */
async function compileAll(srcs, opts) {
    const o = opts || {};
    const flags = o.flags || compileFlags();
    const objDir = path.join(OBJ_ROOT, flagsId(flags));
    fs.mkdirSync(objDir, { recursive: true });
    const n = o.jobs || eco.jobs();

    /* El .o se nombra por el hash del CONTENIDO, no solo por el fichero: las
     * unidades se regeneran con un ROM distinto según la prueba (boot_test usa
     * synth.gba, rom_smoke el ROM real) y comparten rutas. Con nombres fijos se
     * pisarían y cada cambio de prueba volvería a compilar todo. */
    chrono.begin("hash fuentes");
    const todo = [];
    const objs = [];
    for (const src of srcs) {
        const name = path.basename(src, ".c");
        let cur;
        try { cur = md5(fs.readFileSync(src)); }
        catch (e) { console.error(`[cc] no se puede leer ${src}: ${e.message}`); return null; }
        const obj = path.join(objDir, `${name}.${cur.slice(0, 8)}.o`);
        objs.push(obj);
        if (fs.existsSync(obj)) continue;
        todo.push({ src, obj, name });
    }
    chrono.tick("hash fuentes");
    console.error(`[cc] ${srcs.length} fuentes [${flagsId(flags)}]: ${srcs.length - todo.length} cacheadas, ${todo.length} a compilar (${n} workers)`);

    let next = 0, done = 0;
    const failures = [];
    async function worker() {
        for (;;) {
            const k = next++;
            if (k >= todo.length) return;
            const t = todo[k];
            const r = await spawnClang(t.src, t.obj, flags);
            if (r.code === 0 && fs.existsSync(t.obj)) {
                done++;
                if (done % 10 === 0 || done === todo.length) console.error(`[cc]   ${done}/${todo.length} compilados`);
            } else {
                failures.push({ name: t.name, err: r.err });
                console.error(`[cc] FALLO ${t.name} (exit ${r.code})`);
            }
        }
    }
    await chrono.timeA("clang -c", () =>
        Promise.all(Array.from({ length: Math.min(n, Math.max(1, todo.length)) }, worker)));

    if (failures.length) {
        for (const f of failures.slice(0, 3)) console.error(`--- ${f.name} ---\n${f.err}`);
        console.error(`[cc] ${failures.length} ficheros fallidos`);
        return null;
    }
    prune(objDir);
    return objs;
}

/* Deja como mucho 4 variantes por nombre de fuente (las versiones ya no
 * utilizadas del ROM regenerado no sirven para nada). */
function prune(objDir) {
    const byName = new Map();
    for (const x of fs.readdirSync(objDir)) {
        const m = x.match(/^(.+)\.[0-9a-f]{8}\.o$/);
        if (!m) continue;
        const arr = byName.get(m[1]) || [];
        arr.push({ f: x, t: fs.statSync(path.join(objDir, x)).mtimeMs });
        byName.set(m[1], arr);
    }
    for (const [, arr] of byName) {
        arr.sort((a, b) => b.t - a.t);
        for (const old of arr.slice(4)) fs.unlinkSync(path.join(objDir, old.f));
    }
}

/* ---------- CLI ---------- */
if (require.main === module) {
    const argv = process.argv.slice(2);
    /* --flags es opcional: sin ella se usan las flags por defecto */
    const get = (flag) => { const i = argv.indexOf(flag); return i < 0 ? undefined : argv[i + 1]; };
    const srcsFile = get("--srcs");
    if (!srcsFile) { console.error("uso: node ccache.js --srcs <lista> [--flags <fichero>]"); process.exit(2); }
    const srcs = fs.readFileSync(srcsFile, "utf8").split(/\r?\n/).filter(Boolean);
    let flags = compileFlags();
    if (get("--flags")) flags = fs.readFileSync(get("--flags"), "utf8").split(/\r?\n/).filter(Boolean);
    eco.banner();
    compileAll(srcs, { flags }).then((objs) => {
        chrono.report("ccache");
        if (!objs) process.exit(1);
        fs.writeFileSync(srcsFile + ".objs", objs.join("\n"));
        process.exit(0);
    });
}

module.exports = { compileAll, compileFlags, flagsId, OBJ_ROOT, CLANG, OPS };
