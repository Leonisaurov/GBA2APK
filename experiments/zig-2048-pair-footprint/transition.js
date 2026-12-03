"use strict";
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const mask = (1n << 64n) - 1n;
const pack = (lo,hi) => BigInt(lo >>> 0) | (BigInt(hi >>> 0) << 32n);
const rot = (x,n) => ((x << n) | (x >> (64n-n))) & mask;

// Independent mathematical model of Zig 0.14.1 std/Random/Xoshiro256.zig:
// https://github.com/ziglang/zig/blob/0.14.1/lib/std/Random/Xoshiro256.zig
// SHA256 of cached source: 14a3c6cec286362313a36cfc26e58b4d1b270cdcf11c69fe040c5f5d9200cbb7
// This is a reference algorithm, not attribution of the ROM's linked version.
function reference(lanes) {
    const [a,b,c,d] = [0,2,4,6].map(i => pack(lanes[i], lanes[i+1]));
    const cx = c ^ a, dx = d ^ b;
    const next = [a ^ dx, b ^ cx, cx ^ ((b << 17n) & mask), rot(dx,45n)];
    return {next, low: Number((rot((a+d)&mask,23n) + a) & 0xffffffffn)};
}

// Manual limb transcription from exact instructions checked by check.js,
// not a guest execution or a second attestation of ROM contents.
function limb(lanes, fault) {
    const [a,b,c,d,e,f,g,h] = lanes;
    const ex = fault === "xor" ? e | a : e ^ a;
    const fx = f ^ b, gx = g ^ c, hx = h ^ d;
    const next32 = [a ^ gx, b ^ hx, c ^ ex, d ^ fx,
        (c << 17) ^ ex, ((c >>> 15) + (d << 17)) ^ fx,
        (hx << 13) + ((fault === "rotate-lane" ? hx : gx) >>> 19),
        (gx << 13) + (hx >>> 19)];
    const lo = a + g;
    const hi = (b + h + (fault !== "carry" && lo >= 2**32 ? 1 : 0)) >>> 0;
    const low = ((lo << 23) + (hi >>> 9) + a) >>> 0;
    return {next: [0,2,4,6].map(i => pack(next32[i],next32[i+1])), low};
}

const witnesses = Object.fromEntries(["xor","rotate-lane","carry"].map(k=>[k,0]));
for (let i = 0; i < 2048; i++) {
    const bytes = crypto.createHash("sha256").update("original test case " + i).digest();
    const lanes = Array.from({length:8}, (_,j) => bytes.readUInt32LE(j*4));
    const want = reference(lanes);
    assert.deepEqual(limb(lanes), want);
    for (const fault of Object.keys(witnesses)) {
        const bad = limb(lanes, fault);
        if (bad.low !== want.low || bad.next.some((v,j)=>v!==want.next[j])) witnesses[fault]++;
    }
}
assert.ok(Object.values(witnesses).every(n => n > 0));
console.log(JSON.stringify({syntheticStates:2048,witnesses,checksRom:false,checksInitializer:false}));
