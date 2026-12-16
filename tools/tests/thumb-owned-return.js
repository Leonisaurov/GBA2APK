"use strict";
const assert = require("node:assert/strict");
const { proveOwnedReturn, proveOwnedInitialization } = require("../thumb-owned-return");

const { proveEmptySliceInit } = require("../thumb-empty-slice-init");
const { proveOwnedClearVeneer } = require("../thumb-owned-clear-veneer");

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

for (const start of [0xd0, 0x216, 0x34a]) {
    const target = 0x410, call = start + 8;
    const relative = target - call - 4;
    const hi = 0xf000 | ((relative >> 12) & 2047), lo = 0xf800 | ((relative >> 1) & 2047);
    const ops = [0x0020, 0x3004, 0x2301, 0x6003, hi, lo, 0x7163]; // this+4, [word], call, byte at +5
    const check = (replace, approved = true) => {
        const rom = Buffer.alloc(0x600);
        const data = ops.slice();
        if (replace) data[replace[0]] = replace[1];
        data.forEach((op, i) => rom.writeUInt16LE(op, start + i * 2));
        return proveOwnedInitialization(rom, start, start + data.length * 2, {
            ownerReg: 4, bytes: 16,
            allowCall: ({ site, target: t, args }) => approved && site === call && t === target &&
                args[0]?.ownedOffset === 4 && args[3] === 1,
        });
    };
    assert.deepEqual(check(), {
        stores: [{ site: start + 6, offset: 4, width: 4 }, { site: start + 12, offset: 5, width: 1 }],
        calls: [{ site: call, target }],
    });
    assert.equal(check(null, false), null);
    for (const replace of [[0,0x0028], [1,0x3005], [1,0x3010], [1,0x3804], [3,0x6803],
        [3,0x9000], [4,0xe000], [6,0x7003], [6,0x2400]]) assert.equal(check(replace), null);
}
console.log("PASS owned Thumb initialization: 3 relocated write corridors and 30 refusals");

for (const [start, child, receiver, base, saved, count, zero] of [
    [0xd2, 0x380, 8, 6, 5, 4, 3],
    [0x184, 0x2c2, 12, 5, 7, 6, 2],
    [0x268, 0x420, 32, 7, 4, 5, 1],
]) {
    const rom=Buffer.alloc(0x600), pointer=receiver+12, call=start+20, bytes=64;
    const seq=(p,...ops)=>ops.forEach((op,i)=>rom.writeUInt16LE(op,p+2*i));
    const br=(p,t)=>{const d=(t-p-4)>>1;return [0xf000|((d>>11)&2047),0xf800|(d&2047)];};
    const str=(dst,by,off)=>0x6000|((off>>2)<<6)|(by<<3)|dst;
    const savedSet=(1<<base)|(1<<saved)|(1<<count);
    // Independent synthetic caller: write a genuine owner-relative pointer
    // into the receiving subobject before calling the bounded proof.
    seq(start,0x0023,0x3300|pointer,str(3,4,receiver),0x0020,0x3000|receiver,
        0x210b,0x000a,0x2300,0x46c0,0x46c0,...br(call,child));
    seq(child,0xb500|savedSet,base,(1<<3)|saved,0x1a50|count,
        0x280a|(count<<8),0xd814,0x6800,0x2801|(count<<8),0xd012,
        0x2800|(count<<8),0xd110,0x2000|(zero<<8),str(count,base,4),
        0x5400|(count<<6)|zero,0xbc00|savedSet,0xbc01,0x4700);
    const check=(buffer=rom)=>proveOwnedInitialization(buffer,start,call+4,{ownerReg:4,bytes,
        allowCall:({target,args,wordAt})=>proveEmptySliceInit(buffer,target,{
            bytes,receiver:args[0]?.ownedOffset,pointer:wordAt(args[0]?.ownedOffset)?.ownedOffset,
            begin:args[1],end:args[2],extra:args[3]})});
    assert.ok(check());
    for(const [p,h] of [
        [start,0x002b],                  // pointer sourced from unknown r5
        [start+2,0x3300|63+1],          // pointer at extent
        [start+2,0x3300|receiver+4],    // pointer aliases the length field
        [start+4,str(3,4,receiver+4)],  // not subobject field zero
        [start+12,0x2209],              // unequal endpoints
        [start+14,0x2301],              // nonzero extra argument
        [start+16,0x7000|(4<<3)|(receiver<<6)|3], // byte invalidates previous aligned word
        [child+6,0x1a48|count],         // wrong subtraction inputs
        [child+12,0x6840],              // wrong indirection
        [child+22,0x2001|(zero<<8)],    // writes a nonzero terminator
        [child+28,0xbc00|1<<base],      // ABI does not restore saved set
        [child+30,0xbc02],              // return register differs from BX
    ]){
        const mutant=Buffer.from(rom);mutant.writeUInt16LE(h,p);
        assert.equal(check(mutant),null);
    }
}
console.log("PASS empty Thumb slice initializer: 3 relocated owned callers and 36 refusals");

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
    const crtBanks = require("../crt-resource-audit").closedPlans(rom,true)
        .flatMap(plan=>plan.rows.flatMap(row=>row.bank?[row.bank]:[]));
    const proved = [], clears = [];
    const body = proveOwnedInitialization(rom, 0x2f30a, 0x2f3e2, {
        ownerReg: 4, bytes: 0x178, ownerInR0: true, sizeReg: 5,
        allowCall: ({ site, target, args, wordAt }) => {
            const receiver = args[0]?.ownedOffset;
            if (site === 0x2f30e) {
                const clear=proveOwnedClearVeneer(rom,target,crtBanks,{
                    receiver:args[0],fill:args[1],bytes:args[2],extent:0x178});
                if (!clear) return false;
                clears.push(clear.bytes);
                return true;
            }
            const proof = proveEmptySliceInit(rom, target, { bytes: 0x178, receiver,
                pointer: wordAt(receiver)?.ownedOffset, begin: args[1], end: args[2], extra: args[3] });
            if (!proof) return false;
            proved.push([proof.lengthOffset, proof.terminatorOffset]);
            return true;
        },
    });
    assert.equal(body?.stores.length, 42);
    assert.equal(body?.calls.length, 4);
    assert.deepEqual(clears, [376]);
    assert.deepEqual(proved, [[52, 56], [76, 80], [228, 232]]);
    assert.deepEqual(body.stores[0], { site: 0x2f314, offset: 0, width: 4 });
    console.log("PASS Apotris Stats body direct stores stay within the known receiver extent");
}
