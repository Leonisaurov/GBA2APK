"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
// Original semantic fixtures, not a binary recognizer. All four lane proofs
// must already be derived independently before the destination word commits.
const kinds = ["boolean", "u8", "s8", "enum"];
function derive(lanes, use) {
    if (use !== "closed-byte-fields" || lanes.length !== 4) return null;
    const seen = new Set();
    let word = 0;
    for (const { offset, kind, value } of lanes) {
        if (!Number.isInteger(offset) || offset < 0 || offset > 3 || seen.has(offset) ||
            kinds[offset] !== kind || !Number.isInteger(value)) return null;
        const ranges = [[0, 1], [0, 255], [-128, 127], [0, 3]];
        const [lo, hi] = ranges[offset];
        if (value < lo || value > hi) return null;
        seen.add(offset);
        word |= (value & 255) << (8 * offset);
    }
    return word >>> 0;
}
const cases = [[1, 165, -83, 2], [0, 128, -128, 3], [1, 255, 127, 0]];
const words = [];
for (const input of cases) {
    const lanes = input.map((value, offset) => ({value, offset, kind:kinds[offset]}));
    const ref = Buffer.from(input.map(x=>x&255)).readUInt32LE();
    const derived = derive(lanes.reverse(), "closed-byte-fields");
    assert.equal(derived, ref);
    const proof = x => derive(x, "closed-byte-fields");
    assert.equal(proof(lanes.slice(1)), null);
    assert.equal(proof(lanes.map((l,i)=>i===0?{...l,kind:"opaque"}:l)), null);
    assert.equal(proof(lanes.map((l,i)=>i===0?lanes[1]:l)), null);
    assert.equal(proof(lanes.map(l=>l.kind==="enum"?{...l,value:4}:l)), null);
    assert.equal(derive(lanes,"address-escape"), null);
    assert.equal(derive(lanes,"unknown-word-consumer"), null);
    words.push("0x"+derived.toString(16));
}
fs.writeFileSync(process.argv[2], `final class Initializers {
    static int[] words = {${words.join(", ")}};
}\n`);
console.log("PASS semantic proof shape, relocatable lane ordering, six negatives per input");
