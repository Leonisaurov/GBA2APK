'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const api=require('../crt-resource-audit');
const dir=process.argv[2];
for(const [n,src,dest,scalar] of [[0,0x1200,0x03000100,0x00100401],[1,0x1480,0x020011c0,0x00210842]]){
    const b=fs.readFileSync(path.join(dir,`mixed-${n}.gba`));
    const w=(p,v)=>b.writeUInt32LE(v>>>0,p);
    const arm=dest+0x20, read=src+0x24, pool=src+0xb8;
    // Relocate an independent packed-lane loop within each fixture bank.
    // Existing Thumb entry collides with this body if started at +0x20,
    // so point its existing launcher at a copy of that unchanged function.
    b.copy(b,src+0xe0,src+0x90,src+0xa8);
    const start=n?0x2b0:0x240;
    w(start+120,dest+0xe1);
    w(src+0x20,0xe92d47f0);
    w(read,0xe59fe000|(pool-read-8));
    const body=[
        0xe06e728e,0xe1a06287,0xe1811801,0xe0079861,0xe0071001,0xe4908004,
        0xe0064288,0xe04152a4,0xe0244c95,0xe084420e,0xe007a2a4,0xe00645e8,
        0xe04952a4,0xe0244c95,0xe084420e,0xe00742a4,0xe18aa864,0xe482a004,
        0xe2533001,0xcafffff0,0xe8bd47f0,0xe12fff1e
    ];
    body.forEach((x,i)=>w(read+4+4*i,x));
    w(pool,scalar);
    const bank=image=>api.closedPlans(image,true)[0].rows[0].bank;
    const accepted=bank(b);
    assert.ok(accepted.entryPoints.includes(arm));
    assert.equal(accepted.values[accepted.literals.indexOf(pool-src)],scalar);
    assert.ok(accepted.entryPoints.includes(dest+0xe1));
    for(const [delta,word] of [
        [4,0xe06e728d], // changed scalar use
        [24,0xe49e8004], // treat scalar as a base address
        [84,0xe8bd07f0], // omit LR from restore
        [88,0xe12fff17], // branch via derived mask
    ]){
        const bad=Buffer.from(b);
        bad.writeUInt32LE(word>>>0,read+delta);
        assert.ok(!bank(bad).entryPoints.includes(arm));
    }
}
console.log('PASS two relocated packed-lane scalar CRT entries and eight unsafe mutations');
