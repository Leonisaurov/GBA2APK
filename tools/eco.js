/*
 * eco.js — Modo "eco": reduce la demanda térmica de CPU en las pruebas.
 *
 * Se activa con la variable de entorno GBA2APK_ECO=1 (o on/true/yes).
 * No cambia la SEMÁNTICA de ninguna prueba: solo la forma en que el host
 * reparte el trabajo. El runtime GBA avanza los ciclos analíticamente
 * (gba_hw_advance consume los ciclos que cuenta el dispatcher, no el reloj
 * del host), así que bajar prioridad/afinidad o serializar TCG no altera
 * el resultado de los tests.
 *
 * Palancas:
 *   1. prioridad + afinidad del proceso node → los hijos (powershell, clang,
 *      qemu) las HEREDAN por CreateProcess. Es la que más baja la temperatura:
 *      el portátil no entra en turbo si el planificador tiene margen.
 *   2. menos jobs de clang (215MB de C generado es lo más caro de todo).
 *   3. -accel tcg,thread=single en qemu (desactiva la traducción MTTCG en
 *      hilos, que usa varios núcleos).
 *   4. -icount shift=N,sleep=on (opcional, ver qemuArgs): duerme en vez de
 *      quemar CPU cuando el reloj virtual va por delante. Es un dial: cuanto
 *      mayor el shift, menos CPU y más tiempo de pared.
 *
 * Variables:
 *   GBA2APK_ECO          1 → activa el modo eco
 *   GBA2APK_JOBS         nº de compilaciones paralelas (vale también sin eco)
 *   GBA2APK_ECO_CORES    núcleos visibles (default 2; 0 = sin límite)
 *   GBA2APK_ECO_PRIORITY belownormal (default) | idle
 *   GBA2APK_ECO_SHIFT    shift de -icount (default 0 = no usar icount)
 *   GBA2APK_ECO_TIMEFACTOR multiplicador de timeouts en eco (default 4)
 */
"use strict";

const os = require("os");
const { spawnSync } = require("child_process");

const TRUTHY = /^(1|on|true|yes)$/i;

function isEco() {
    return TRUTHY.test(process.env.GBA2APK_ECO || "");
}

function totalCores() {
    return Math.max(2, os.cpus().length);
}

/* cuántos hilos de trabajo pedimos al planificador */
function ecoCores() {
    if (!isEco()) return 0;
    const n = parseInt(process.env.GBA2APK_ECO_CORES || "2", 10);
    if (!n || n <= 0) return 0;
    return Math.min(n, totalCores());
}

/* número de compilaciones de clang en paralelo */
function jobs() {
    const env = parseInt(process.env.GBA2APK_JOBS || "", 10);
    if (env > 0) return env;
    if (isEco()) return 2;
    return Math.max(2, totalCores() - 2);
}

/*
 * Recorta prioridad y afinidad del proceso ACTUAL. Los hijos heredan ambos
 * atributos, así que una sola llamada al arrancar del test gobierna toda la
 * cadena (powershell → clang, qemu). Silente si falla: es confort, no
 * corrección.
 */
let applied = false;
function selfThrottle() {
    if (!isEco() || applied) return false;
    applied = true;
    const prio = /^(idle|belownormal|high)$/i.test(process.env.GBA2APK_ECO_PRIORITY || "")
        ? process.env.GBA2APK_ECO_PRIORITY
        : "BelowNormal";
    const cores = ecoCores();
    const mask = cores > 0 ? (0xFFFFFFFF >>> (32 - Math.min(cores, 32))) : 0;
    const ps = [
        `$p = Get-Process -Id ${process.pid} -ErrorAction Stop`,
        `$p.PriorityClass = [System.Diagnostics.ProcessPriorityClass]::${prio}`,
        mask ? `$p.ProcessorAffinity = [IntPtr]${mask}` : "Continue",
    ].join("; ");
    const r = spawnSync("powershell", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", ps],
        { encoding: "utf8" });
    if (r.status !== 0) {
        console.error("[eco] no se pudo recortar prioridad/afinidad: " + (r.stderr || "").trim());
        return false;
    }
    console.error(`[eco] prioridad=${prio} afinidad=${mask ? "0x" + mask.toString(16) + ` (${cores} núcleos)` : "sin límite"}`);
    return true;
}

/* argumentos de estrangulamiento para qemu-system-* */
function qemuArgs() {
    if (!isEco()) return [];
    const a = ["-accel", "tcg,thread=single"];
    const shift = parseInt(process.env.GBA2APK_ECO_SHIFT || "0", 10);
    if (shift > 0) a.push("-icount", `shift=${shift},sleep=on`);
    return a;
}

/*
 * Los timeouts de las pruebas son de pared. En eco el mismo trabajo tarda
 * bastante más (menos núcleos + TCG en un hilo), así que se multiplican para
 * que un portátil frío no haga FALLAR un test que en realidad va bien.
 *
 * Con presupusto largo (≥10 min) solo se duplica: multiplicar por 4 un smoke
 * de 90 min serían 6 horas de CPU, justo lo que este modo quiere evitar.
 */
function scaleMs(ms) {
    if (!isEco()) return ms;
    let f = parseInt(process.env.GBA2APK_ECO_TIMEFACTOR || "4", 10);
    if (!(f > 1)) return ms;
    if (ms >= 600000) f = Math.min(f, 2);
    return ms * f;
}

function banner() {
    if (!isEco()) return;
    const shift = parseInt(process.env.GBA2APK_ECO_SHIFT || "0", 10);
    console.error(`[eco] modo eco ACTIVO — jobs=${jobs()} qemu=thread=single${shift ? ` icount=shift=${shift},sleep=on` : ""}`);
    selfThrottle();
}

module.exports = { isEco, jobs, ecoCores, qemuArgs, scaleMs, selfThrottle, banner };
