"use strict";

// Witness only. The original-byte shape and exhaustive reset-rooted owner
// inventory come from independent analysis, not the emitter or its labels.
const B = 0x08000000;
function inspect(rom, blocks, shape, witness, renderThumb) {
    if (!Buffer.isBuffer(rom) || !Array.isArray(blocks) ||
        shape?.admission !== false || witness?.complete !== true ||
        witness?.root !== B || !(witness.owners instanceof Map) ||
        typeof renderThumb !== "function") return null;
    const {loop, load, store, retired, rows} = shape;
    if (!Number.isSafeInteger(loop) || loop < B + 0xc0 || loop % 2 ||
        loop + 20 > B + rom.length || load !== loop + 10 || store !== loop + 12 ||
        retired !== loop + 18 || !Array.isArray(rows) || rows.length === 0 ||
        witness.owners.size === 0 || witness.owners.size > 6) return null;

    const word = pc => rom.readUInt16LE(pc - B);
    const op = word(load);
    const mask = op & 0xff;
    if ((op & 0xf800) !== 0xc800 || !mask || (mask & (mask - 1)) ||
        (mask & (1 << ((op >>> 8) & 7))) || word(load - 2) !== 0xd003 ||
        word(load + 6) !== 0xd1fb) return null;
    const calls = new Set(rows.map(r => r?.call));
    const callsLoop = pc => {
        if (!Number.isSafeInteger(pc) || pc < B + 0xc0 || pc % 2 || pc + 4 > B + rom.length)
            return false;
        const first = word(pc), second = word(pc + 2);
        const hi = (first << 21) >> 21;
        return (first & 0xf800) === 0xf000 && (second & 0xf800) === 0xf800 &&
            pc + 4 + 4096 * hi + 2 * (second & 0x7ff) === loop;
    };
    if (calls.size !== rows.length || !Array.from(calls).every(callsLoop)) return null;
    const equalPreds = (a,b) => a instanceof Set && a.size === b.size && [...a].every(p => b.has(p));
    const rendered = new Map();
    for (let pc = loop; pc <= load; pc += 2) {
        const effect = renderThumb(word(pc), pc);
        if (typeof effect !== "string" || !effect || effect.includes("\n")) return null;
        rendered.set(pc, "  " + effect.replace(/goto gba_dispatch;/g, "return;"));
    }
    const expected = new Map();
    const covered = new Set();
    for (const [key, proof] of witness.owners) {
        if (!Number.isSafeInteger(key) || key < loop + 1 || key > load + 1 || key % 2 !== 1 ||
            proof?.complete !== true || proof?.resetRooted !== true || !Array.isArray(proof.prefix)) return null;
        const entry = key - 1;
        const required = entry === loop ? calls : new Set(entry === load ? [load - 2, load + 6] : [entry - 2]);
        if (!equalPreds(proof.from, required) || proof.prefix.length !== (load - entry) / 2 + 1 ||
            proof.prefix.some((pc,i) => pc !== entry + i * 2)) return null;
        if (entry !== load) covered.add(load - 2);
        else for (const from of proof.from) covered.add(from);
        expected.set(key, proof.prefix.slice());
    }
    if (!covered.has(load + 6) || !covered.has(load - 2)) return null;

    const found = new Map();
    const seenKeys = new Set();
    const marker = /^\s*\/\*\s*0x([0-9a-f]+):[^\n]*\*\/\s*$/i;
    for (let blockIndex = 0; blockIndex < blocks.length; blockIndex++) {
        const b = blocks[blockIndex];
        if (!b || !Array.isArray(b.lines)) return null;
        if (expected.has(b.key)) {
            if (seenKeys.has(b.key)) return null;
            seenKeys.add(b.key);
        }
        const sequence = [];
        for (let i = 0; i < b.lines.length; i++) {
            if (typeof b.lines[i] !== "string") return null;
            const m = marker.exec(b.lines[i]);
            if (!m) continue;
            const pc = Number.parseInt(m[1],16);
            sequence.push({pc,i});
            if (pc !== load) continue;
            if (b.aliasOf !== undefined || b.auditRoot === "pointer-scan" || b.pointerGuess === true ||
                !expected.has(b.key) || found.has(b.key)) return null;
            const prefix = expected.get(b.key);
            if (sequence.length !== prefix.length || sequence.some(({pc: p, i: j}, k) =>
                p !== prefix[k] || j !== 2*k || b.lines[j+1] !== rendered.get(p))) return null;
            found.set(b.key, Object.freeze({key:b.key, blockIndex, lineIndex:i+1, site:load}));
        }
    }
    if (found.size !== expected.size) return null;
    return Object.freeze({admission:false, sites:Object.freeze(Array.from(found.values()))});
}
module.exports = {inspect};
