"use strict";
const assert = require("node:assert/strict");
const { proveOwnedReturn } = require("../thumb-owned-return");

const ROM = 0x08000000;
function fixture(start, ops, { ownerReg = 4, stack = ["saved", "return"], type = true } = {}) {
    const rom = Buffer.alloc(0x600), end = start + ops.length * 2;
    const literal = (end + 7) & ~3, addressPoint = ROM + ((start + 0x83) & ~3);
    for (const [i, op] of ops.entries())
        rom.writeUInt16LE(op === "literal" ? 0x4b00 | ((literal - ((start + i * 2 + 4) & ~3)) >>> 2) : op, start + i * 2);
    rom.writeUInt32LE(addressPoint, literal);
    return { expected: { addressPoint, store: start + 4 },
        actual: proveOwnedReturn(rom, start, end, { ownerReg, stack, allowAddressPoint: v => type && v === addressPoint }) };
}
const bx = ["literal", 0x0020, 0x6023, 0xbc80, 0x46b8, 0xbc02, 0x4708];
const pop = ["literal", 0x4620, 0x6023, 0xbd80];
for (const start of [0xd0, 0x216, 0x34a]) {
    for (const ops of [bx, pop]) {
        const { actual, expected } = fixture(start, ops);
        assert.deepEqual(actual, expected);
    }
    for (const [ops, options] of [
        [bx, { ownerReg: 5 }], [pop, { type: false }], [bx, { stack: ["return", "saved"] }],
        [pop, { stack: ["saved", "return", "saved"] }],
        [["literal", 0xe000, ...bx.slice(2)]], // bypass
        [["literal", 0x0020, 0x6023, 0x6023, ...bx.slice(3)]], // re-publication
        [["literal", 0x0020, 0x6043, ...bx.slice(3)]], // wrong field
        [["literal", 0x0020, 0x6023, 0x2000, ...bx.slice(3)]], // return other value
        [[...pop, 0x46c0]], // misleading bytes after termination
    ]) assert.equal(fixture(start, ops, options).actual, null);
}
console.log("PASS owned Thumb factory return: 6 relocated positive and 27 rejected tails");

// Optional author-published ROM observed by the existing Stats frontier.
// This checks the tail only; the address comparison does not certify RTTI,
// factory reachability, or all writes performed by the earlier constructor.
if (process.argv[2]) {
    const rom = require("node:fs").readFileSync(process.argv[2]);
    const sha = require("node:crypto").createHash("sha256").update(rom).digest("hex");
    assert.equal(sha, "4691845d1b45608f162479b5e7d1eed56088dc7720d2591d74b274d5c103f83b");
    const actual = proveOwnedReturn(rom, 0x2f3e2, 0x2f3f2, {
        ownerReg: 4, stack: ["saved", "saved", "saved", "saved", "saved", "return"],
        allowAddressPoint: v => v === 0x08085598,
    });
    assert.deepEqual(actual, { addressPoint: 0x08085598, store: 0x2f3e6 });
    console.log("PASS Apotris Stats factory tail stores the expected address point on its returned receiver");
}
