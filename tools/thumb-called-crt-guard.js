"use strict";

// Candidate guard only. It consumes a separately established structural
// proof and must not be used to prove code reachability or source ownership.
const WORD = 4;
const ROM_MIN = 0x080000cc;
const ROM_END = 0x0a000000;
const THREAD_T = 0x20;
const isU32 = n => Number.isInteger(n) && n >= 0 && n <= 0xffffffff;
const aligned = n => isU32(n) && n % WORD === 0;
const exactWram = (base, end) =>
    (base >= 0x02000000 && end <= 0x02040000) ||
    (base >= 0x03000000 && end <= 0x03007ffc);

function makeGuard(proof) {
    if (proof?.admission !== false || !Array.isArray(proof.rows) ||
        !proof.rows.length || proof.rows.length > 32) return null;
    const { loop, load, store, retired } = proof;
    if (![loop, load, store, retired].every(p => isU32(p) && p % 2 === 0) ||
        loop < 0x080000c0 || retired >= ROM_END ||
        load !== loop + 10 || store !== loop + 12 || retired !== loop + 18) return null;
    const rows = new Map();
    for (const row of proof.rows) {
        const { call, link, continuation, source, destination, bytes, iterations, kind } = row ?? {};
        if (!isU32(call) || call % 2 || call < 0x080000c6 ||
            continuation !== call + 4 || continuation >= ROM_END ||
            link !== continuation + 1 || rows.has(link) ||
            !aligned(source) || !aligned(destination) || !aligned(bytes) ||
            bytes > 0x8000 || iterations !== bytes / WORD ||
            kind !== (bytes ? "copy" : "empty")) return null;
        if (bytes && (source < ROM_MIN || source + bytes > ROM_END ||
            !exactWram(destination, destination + bytes))) return null;
        rows.set(link, Object.freeze({ call, link, continuation, source, destination, bytes, kind }));
    }

    return function guard(state) {
        const { pc, lr, cpsr, source, destination, remaining } = state ?? {};
        if (!isU32(cpsr) || (cpsr & THREAD_T) === 0 || !isU32(lr) ||
            !aligned(source) || !aligned(destination) || !aligned(remaining)) return null;
        const row = rows.get(lr);
        if (!row) return null;
        if (row.kind === "empty") {
            // Zero count reaches BX LR and never reaches either memory site.
            // Preserve raw pointer values, which the zero route never reads.
            return pc === retired && remaining === 0 && source === row.source &&
                destination === row.destination
                ? Object.freeze({ kind: "empty", row, offset: 0 }) : null;
        }
        if ((pc !== load && pc !== store) || remaining === 0 || remaining > row.bytes) return null;
        // Remaining determines exactly one iteration. LDMIA has already
        // incremented source at STMIA, but SUBS has not yet run.
        const offset = row.bytes - remaining;
        if (destination !== row.destination + offset ||
            source !== row.source + offset + (pc === store ? WORD : 0)) return null;
        return Object.freeze({ kind: pc === load ? "load" : "store", row, offset });
    };
}

module.exports = { makeGuard };
