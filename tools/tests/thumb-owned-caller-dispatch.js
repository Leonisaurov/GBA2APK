"use strict";

const assert = require("node:assert/strict");
const { proveOwnedReturn, proveOwnedCallToTailDispatch } = require("../thumb-owned-return");
const ROM = 0x08000000;
let positives = 0, rejections = 0;
for (const base of [0x100, 0x102, 0x1d0, 0x1d2, 0xafe, 0x1510]) {
    for (const style of ["fallthrough", "forward", "backward"]) {
        const rom = Buffer.alloc(0x4000);
        const factory = base + (style === "backward" ? 0x100 : 0);
        const call = base + 0x40, end = call + (style === "fallthrough" ? 10 : 12);
        const consumer = style === "backward" ? base + 0x20
            : style === "forward" ? base + 0x80 : end;
        const consumerEnd = consumer + 10;
        const point = ROM + (base & ~3) + 0x200, target = ROM + base + 0x301;
        const delta = factory - call - 4;
        const ops = [0xf000 | ((delta >> 12) & 2047), 0xf800 | ((delta >> 1) & 2047),
            0x0004, 0x0008, 0x4620]; // Save receiver in r4, clobber from r1, restore r4.
        if (style !== "fallthrough") ops.push(0xe000 | (((consumer - end - 2) >> 1) & 2047));
        const put = (a, words) => words.forEach((x, i) => rom.writeUInt16LE(x, a + i * 2));
        put(factory, [0x4803, 0x6020, 0x0020, 0xbd00]);
        rom.writeUInt32LE(point, ((factory + 4) & ~3) + 12);
        put(call, ops);
        put(consumer, [0x0004, 0x6821, 0x68ca, 0x4694, 0x4760]);
        rom.writeUInt32LE(target, point - ROM + 12);
        const opts = { consumer, consumerEnd, slot: 12,
            proveFactory: f => f.factory === factory && f.call === call && f.continuation === call + 4
                ? proveOwnedReturn(rom, factory, factory + 8, {
                    ownerReg: 4, stack: ["return"], allowAddressPoint: p => p === point,
                }) : null,
            allowAddressPoint: (p, s) => p === point && s === 12,
            allowTarget: t => t === target };
        const run = (o = opts, e = end) => proveOwnedCallToTailDispatch(rom, call, e, o);
        assert.deepEqual(run(), { factory, continuation: call + 4, consumer, addressPoint: point,
            slot: 12, target, receiverLoad: consumer + 2, slotLoad: consumer + 4, dispatch: consumer + 8 });
        positives++;
        const rejectWord = (i, bad) => {
            rom.writeUInt16LE(bad, call + 2 * i);
            assert.equal(run(),null);
            rom.writeUInt16LE(ops[i], call + 2 * i);
            rejections++;
        };
        rejectWord(1, ops[1] ^ 1); // Different factory, otherwise valid BL.
        rejectWord(1, 0xe000); // Not the second half of BL.
        rejectWord(2, 0x6000); // intervening write, can overwrite the address point.
        rejectWord(2, 0x6800); // intervening read not a proven effect.
        rejectWord(2, 0xe000); // early transfer, bypasses continuation.
        rejectWord(2, 0xd000); // conditional transfer, has two successors.
        rejectWord(2, 0xbd00); // alternate return.
        rejectWord(2, 0x46a5); // touches SP.
        rejectWord(4, 0x4630); // restores r0 from an unknown register.
        if (style !== "fallthrough") rejectWord(5, ops[5] ^ 1); // wrong tail target.
        for (const o of [
            {consumer: consumer + 2}, {consumer: call + 4}, {consumerEnd: consumer},
            {proveFactory: () => null}, {slot: 8}, {allowAddressPoint: () => false}, {allowTarget: () => false},
        ]) {
            assert.equal(run({...opts, ...o}),null);
            rejections++;
        }
        // Same exact factory and corridor, but a distinct compiler lowering:
        // MOVS offsets enter the register-indexed word loads in the consumer.
        const indexed = [0x2300, 0x58c1, 0x230c, 0x58ca, 0x4694, 0x4760];
        put(consumer,indexed);
        const indexedOpts = {...opts, consumerEnd: consumer + 2 * indexed.length};
        assert.deepEqual(run(indexedOpts), { factory, continuation: call + 4, consumer, addressPoint: point,
            slot: 12, target, receiverLoad: consumer + 2, slotLoad: consumer + 6, dispatch: consumer + 10 });
        positives++;
        rom.writeUInt16LE(0x2308, consumer + 4);
        assert.equal(run(indexedOpts),null);
        rejections++;
    }
}
console.log(`OWNED_CALLER_DISPATCH_OK relocated=${positives} refused=${rejections}`);
