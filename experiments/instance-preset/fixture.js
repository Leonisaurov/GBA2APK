"use strict";
const fs = require("node:fs");
const ROM = 0x08000000, EWRAM = 0x02000000;
const variants = [
    {arm:0x180,thumb:0xc0, literal:0x108, source:0x220, object:EWRAM+0x140},
    {arm:0x1c0,thumb:0xd8, literal:0x11c, source:0x364, object:EWRAM+0x294}
];
// Independent signed/raw scalar defaults, not the game's original values.
const words = [7,-12,0,-1,15,-9,0x1100013,42,0x07654321];
function fixture(index, consumer=false) {
    const spec = variants[index];
    if (!spec) throw new RangeError("fixture variant");
    const b = Buffer.alloc(0x800);
    b[0xb2] = 0x96;
    const arm=spec.arm;
    b.writeUInt32LE((0xea000000|((arm-8)>>>2))>>>0,0);
    for (const [at, v] of [[arm,0xe59f0004],[arm+4,0xe59f3004],[arm+8,0xe12fff13],
        [arm+12,spec.object],[arm+16,ROM+spec.thumb+1],[spec.literal,ROM+spec.source]])
        b.writeUInt32LE(v >>> 0, at);
    const readSite = spec.thumb + 6, imm = (spec.literal - ((readSite+4)&~3)) >>> 2;
    [
        0x0007, // MOVS r7,r0: instance pointer
        0x003a, // MOVS r2,r7
        0x32a5, // ADDS r2,#165
        0x4b00 | imm, // LDR r3,[PC,#imm] (relocated initializer)
        0x32ff, // ADDS r2,#255; total field offset +0x1a4
        0xcb23,0xc223,0xcb23,0xc223,0xcb23,0xc223, // 3× LDMIA/STMIA r0,r1,r5
        ...(consumer ? [
            0xe7ff, // branch to the next halfword, a distinct runnable evaluator entry
            0x003a,0x32a5,0x32ff, // address two mutable fields from instance again
            0x6813,0x6854, // LDR r3,[r2]; LDR r4,[r2,#4]
            0x2603,0x4373, // MULS r3,r6; r6=3
            0x2605,0x4374, // MULS r4,r6; r6=5
            0x191b,0x603b // ADDS r3,r3,r4; STR r3,[r7]
        ] : []),
        0xe7fe // park
    ].forEach((v,i)=>b.writeUInt16LE(v,spec.thumb+2*i));
    words.forEach((v,i)=>b.writeInt32LE(v,spec.source+4*i));
    // Reject a verifier that silently treats the following word as a field.
    b.writeUInt32LE(ROM + 0x540,spec.source+36);
    return b;
}
if (require.main === module) fs.writeFileSync(process.argv[2],fixture(Number(process.argv[3]),process.argv[4]==="consumer"));
module.exports = {fixture};
