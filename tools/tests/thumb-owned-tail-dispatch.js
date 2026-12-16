"use strict";

const assert = require("node:assert/strict");
const { proveOwnedReturn, proveOwnedTailDispatch } = require("../thumb-owned-return.js");
const ROM = 0x08000000;
let accepted = 0, rejected = 0;
for (const base of [0x100, 0x102, 0x1d0, 0x1d2, 0xafe, 0x1500]) {
    const rom = Buffer.alloc(0x2000);
    const consumer = base + 0x20, point = ROM + (base & ~3) + 0x90;
    const target = ROM + base + 0x101;
    const factory = [0x4803, 0x6020, 0x0020, 0xbd00]; // LDR r0,literal; STR r0,[r4]; MOV r0,r4; POP PC
    factory.forEach((op, i) => rom.writeUInt16LE(op, base + i * 2));
    rom.writeUInt32LE(point, ((base + 4) & ~3) + 12);
    const publication = proveOwnedReturn(rom, base, base + 8, {
        ownerReg: 4, stack: ["return"], allowAddressPoint: x => x === point,
    });
    assert.equal(publication?.addressPoint, point);
    rom.writeUInt32LE(target, point - ROM + 12);
    const ops = [0x0004, 0x6821, 0x68ca, 0x4694, 0x4760]; // MOV r4,r0; LDR r1,[r4]; LDR r2,[r1,#12]; MOV ip,r2; BX ip
    ops.forEach((op, i) => rom.writeUInt16LE(op, consumer + i * 2));
    const opts = { publication, slot: 12,
        allowAddressPoint: (p, slot) => p === point && slot === 12,
        allowTarget: t => t === target };
    const run = (options = opts) => proveOwnedTailDispatch(rom, consumer, consumer + 10, options);
    assert.deepEqual(run(), { addressPoint: point, slot: 12, target, receiverLoad: consumer + 2,
        slotLoad: consumer + 4, dispatch: consumer + 8 });
    accepted++;
    for (const [i, replacement] of [
        [0, 0x000c], // wrong receiver
        [1, 0x6861], // nonzero receiver offset
        [2, 0x688a], // wrong slot
        [3, 0x468c], // table pointer into IP, not callable entry
        [3, 0x0010], // clobber r0 with loaded slot
        [3, 0x6022], // write through owned alias
        [3, 0xf000], // call
        [3, 0xe000], // branch
    ]) {
        rom.writeUInt16LE(replacement, consumer + i * 2);
        assert.equal(run(), null);
        rejected++;
        rom.writeUInt16LE(ops[i], consumer + i * 2);
    }
    for (const o of [{slot: 8}, {publication: null}, {allowTarget: () => false}, {allowAddressPoint: () => false}]) {
        assert.equal(run({...opts, ...o}), null);
        rejected++;
    }
    // Different compiler shapes: word register-offset uses exact byte offsets.
    const indexed = [0x2300, 0x58c1, 0x230c, 0x58ca, 0x4694, 0x4760];
    const setIndexed = values => values.forEach((op,i) => rom.writeUInt16LE(op,consumer+i*2));
    const runIndexed = () => proveOwnedTailDispatch(rom,consumer,consumer+12,opts);
    setIndexed(indexed);
    assert.deepEqual(runIndexed(), { addressPoint: point, slot: 12, target, receiverLoad: consumer + 2,
        slotLoad: consumer + 6, dispatch: consumer + 10 });
    accepted++;
    for (const [i, replacement] of [
        [0, 0x2304], // receiver must dereference offset zero
        [1, 0x5881], // dynamic offset in unknown r2
        [1, 0x5cc1], // LDRB, not a word
        [2, 0x2303], // index is a byte offset, not word-scaled
        [2, 0x230d], // does not round to an aligned slot
        [2, 0x0003], // receiver-derived offset
        [2, 0x200c], // clobbers r0 and leaves r3 at zero
        [3, 0x58c2], // wrong base, uses receiver
        [3, 0x588a], // unknown offset
        [3, 0x508a], // memory write
    ]) {
        setIndexed(indexed);
        rom.writeUInt16LE(replacement, consumer + i * 2);
        assert.equal(runIndexed(), null);
        rejected++;
    }
    // ADD takes an unscaled byte displacement; LDR's immediate is
    // scaled. The sum must still equal exactly the certified slot (12).
    const split = [0x6801, 0x3108, 0x684a, 0x4710];
    const runSplit = () => proveOwnedTailDispatch(rom,consumer,consumer+8,opts);
    setIndexed(split);
    assert.deepEqual(runSplit(), { addressPoint: point, slot: 12, target, receiverLoad: consumer,
        slotLoad: consumer + 4, dispatch: consumer + 6 });
    accepted++;
    for (const [i, replacement] of [
        [1, 0x3008], // arithmetic on receiver, not the table
        [1, 0x3208], // unknown base register, not the table
        [1, 0x3107], // unaligned base, would alter load semantics
        [1, 0x3104], // exact wrong slot
        [1, 0x31fc], // beyond the certified slot
        [1, 0x3908], // subtraction not part of this rule
        [2, 0x680a], // missing remainder
        [2, 0x688a], // overshoots the certified slot
        [2, 0x6842], // uses receiver, not table
    ]) {
        setIndexed(split);
        rom.writeUInt16LE(replacement, consumer + 2 * i);
        assert.equal(runSplit(), null);
        rejected++;
    }
    for (const badTarget of [target - 1, ROM + consumer + 1, ROM + rom.length + 1]) {
        rom.writeUInt32LE(badTarget, point - ROM + 12);
        assert.equal(run({...opts, allowTarget: () => true}), null);
        rejected++;
    }
}
console.log(`OWNED_TAIL_DISPATCH_OK relocated=${accepted} rejected=${rejected}`);
