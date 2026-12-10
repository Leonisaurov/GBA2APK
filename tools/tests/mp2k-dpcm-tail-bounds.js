"use strict";

const assert = require("node:assert/strict");
const voices = require("../mp2k-voices");
const ROM = 0x08000000;

// An independent operand cursor models the seed, low nibble, and subsequent
// high/low pairs in pret/pokefirered src/m4a_1.s, not the parser's size formula.
// The logical lookahead is decoded too. The rest of the decoder's physical
// 64-element scratch fill is NOT evidence that adjacent bytes belong to it.
function operandOffsets(count) {
    const offsets = [];
    let byte = 0;
    for (let i = 0; i < count; i++) {
        offsets.push(byte);
        const slot = i % 64;
        if (slot === 0 || slot % 2 === 1) byte++;
    }
    return offsets;
}

function make(group, wave, size, len, poison) {
    const rom = Buffer.alloc(len, poison);
    rom.fill(0, group, group + 12);
    rom[group] = 0x20; // ToneData compressed PCM.
    rom[group + 1] = 60;
    rom.writeUInt32LE(ROM + wave, group + 4);
    rom.writeUInt16LE(1, wave);
    rom.writeUInt16LE(0x4000, wave + 2);
    rom.writeUInt32LE(0x123400, wave + 4);
    rom.writeUInt32LE(size - 1, wave + 8); // last valid loop start
    rom.writeUInt32LE(size, wave + 12);
    for (let i = 0, n = operandOffsets(size + 1).at(-1) + 1; i < n && wave + 16 + i < len; i++)
        rom[wave + 16 + i] = (173 * i + 81) & 255;
    return rom;
}

let exact = 0, rejected = 0, trailingIgnored = 0;
for (const [group, wave] of [[0x100,0x140],[0x1fc,0x400]]) {
    const bank = new Map([[ROM + group, new Set([0])]]);
    const get = rom => voices.prepare(rom, bank).samples.get(ROM + wave);
    for (let size = 1; size <= 192; size++) {
        const logical = operandOffsets(size + 1);
        const physical = operandOffsets(Math.ceil((size + 1) / 64) * 64);
        const used = logical.at(-1) + 1, span = physical.at(-1) + 1;
        const end = wave + 16 + used;
        const clean = make(group, wave, size, end, 0);
        const got = get(clean);
        assert.deepEqual([got.size, got.start, got.used, got.span], [size, size - 1, used, span]);
        exact++;
        assert.equal(get(clean.subarray(0, end - 1)), undefined, "only the last necessary byte missing");
        const invalidLoop = Buffer.from(clean);
        invalidLoop.writeUInt32LE(size, wave + 8);
        assert.equal(get(invalidLoop), undefined, "loop at the first invalid logical index");
        rejected += 2;
        if (used < span) {
            assert.deepEqual(get(make(group, wave, size, wave + 16 + span, 0x00)), got);
            assert.deepEqual(get(make(group, wave, size, wave + 16 + span, 0xff)), got);
            trailingIgnored += 2;
        }
    }
}
console.log(`PASS MP2K DPCM tail ownership: ${exact} exact ends, ${rejected} rejected bounds/loops, ${trailingIgnored} adjacent-fill variants`);
