/*
 * chrono.js — Duraciones por fase, para decidir con números y no con intuiciones.
 *
 * El coste real del pipeline (recompilar → compilar 215 MB de C → enlazar → QEMU
 * bajo TCG) no se había medido nunca: sin esto cualquier optimización de tiempo
 * es una corazonada. Se imprime un resumen al final por stderr.
 *
 * Uso:
 *   const chrono = require("../chrono.js");
 *   chrono.time("qemu", () => spawnSync(...));      // síncrono
 *   await chrono.timeA("compilar", () => pool);      // asíncrono
 *   chrono.report();                                →  [time] qemu        41,2 s
 */
"use strict";

const totals = new Map();

function add(label, ms) {
    const cur = totals.get(label) || { ms: 0, n: 0 };
    cur.ms += ms; cur.n += 1;
    totals.set(label, cur);
}

function now() { return Number(process.hrtime.bigint()) / 1e6; }

function time(label, fn) {
    const t0 = now();
    try { return fn(); }
    finally { add(label, now() - t0); }
}

async function timeA(label, fn) {
    const t0 = now();
    try { return await fn(); }
    finally { add(label, now() - t0); }
}

function fmt(ms) {
    if (ms < 1000) return ms.toFixed(0) + " ms";
    const s = ms / 1000;
    if (s < 60) return s.toFixed(1) + " s";
    return Math.floor(s / 60) + " m " + (s % 60).toFixed(0) + " s";
}

function report(prefix) {
    const rows = [...totals.entries()].sort((a, b) => b[1].ms - a[1].ms);
    if (!rows.length) return;
    const total = rows.reduce((a, [, v]) => a + v.ms, 0);
    console.error("");
    console.error("─── tiempos" + (prefix ? " (" + prefix + ")" : "") + " ───");
    for (const [label, v] of rows) {
        console.error(`  ${label.padEnd(18)} ${fmt(v.ms).padStart(10)}${v.n > 1 ? `   (${v.n})` : ""}`);
    }
    console.error(`  ${"TOTAL".padEnd(18)} ${fmt(total).padStart(10)}`);
}

/* Marcador de inicio/fin por pares (para fases que no envuelven una función). */
function begin(label) { totals.set("@" + label, { t0: now() }); }
function tick(label) {
    const k = totals.get("@" + label);
    if (!k) return;
    totals.delete("@" + label);
    add(label, now() - k.t0);
}

module.exports = { time, timeA, report, begin, tick, fmt };
