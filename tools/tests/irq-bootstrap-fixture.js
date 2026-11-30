"use strict";
const fs=require("node:fs"),assert=require("node:assert/strict"),api=require("../irq-bootstrap-lowering");
const [dir]=process.argv.slice(2),ROM=0x08000000;
for(const [id,bank,dest] of [[0,0x400,0x03002000],[1,0x540,0x03002200]]){
    const b=Buffer.alloc(0x900),w=(p,v)=>b.writeUInt32LE(v>>>0,p),h=(p,v)=>b.writeUInt16LE(v,p);
    const thumb=0x240,run=thumb+28,callbacks=dest-0x80,tab=0x700;
    w(0,0xea00007e);b[0xb2]=0x96;
    w(0x200,0xe59f0000);w(0x204,0xe12fff10);w(0x208,ROM+thumb+1);
    let pool=0x2c0;
    const lit=(p,reg,v)=>{h(p,0x4800|(reg<<8)|((pool-((p+4)&~3))/4));w(pool,v);pool+=4;};
    lit(thumb,5,ROM+bank);lit(thumb+2,4,dest);lit(thumb+4,3,ROM+tab);lit(thumb+6,2,callbacks);
    [0x210d,0xcb01,0xc201,0x3901,0x2900,0xdafa].forEach((op,i)=>h(thumb+8+2*i,op));
    lit(run-8,0,0x040000d4);h(run-6,0x6005);h(run-4,0x6044);lit(run-2,1,0x84000020);
    h(run,0x6081);h(run+2,0x6880);lit(run+4,0,0x03007ffc);h(run+6,0x6004);
    h(run+8,0x2747);h(run+10,0xe7fe);
    h(0x340,0x4770);
    for(let i=0;i<14;i++)w(tab+4*i,ROM+0x341);
    for(let i=0;i<0x48;i+=4)w(bank+i,0xe1a00000);
    [0xe3a03301,0xe2833c02,0xe5932000,0xe1d310b8,0xe14f0000,0xe92d400f]
        .forEach((op,i)=>w(bank+4*i,op));
    w(bank+0x18,0xe59f0028);w(bank+0x1c,0xe59f1028);
    w(bank+0x20,0xe92d4000);w(bank+0x24,0xe28fe000);w(bank+0x28,0xe12fff10);
    w(bank+0x2c,0xe8bd4000);w(bank+0x34,0xe8bd400f);w(bank+0x40,0xe169f000);
    w(bank+0x44,0xe12fff1e);w(bank+0x48,callbacks);w(bank+0x4c,0x03007100+id*4);
    const proof=api.inspect(b,run);
    assert.deepEqual(proof,{bytes:128,codeBytes:72,offsets:[72,76],values:[callbacks,0x03007100+id*4],
        source:ROM+bank,dest,control:0x84000020,site:ROM+run,callbackTargets:[ROM+0x341]});
    const badCallback=Buffer.from(b);badCallback.writeUInt32LE(ROM+tab+1,tab);
    assert.deepEqual(api.inspect(badCallback,run).callbackTargets,[]);
    for(const mutation of [
        x=>x.writeUInt16LE(0x6080,run),x=>x.writeUInt32LE(0x80000020,0x2d4),
        x=>x.writeUInt32LE(0x08000200,bank+0x48),x=>x.writeUInt32LE(0xe12fff11,bank+0x28),
        x=>x.writeUInt32LE(0xea000040,bank+0x30),x=>x.writeUInt32LE(0xe3a00000,bank+0x40),
    ]){
        const bad=Buffer.from(b);mutation(bad);assert.equal(api.inspect(bad,run),null);
    }
    fs.writeFileSync(`${dir}/irq-boot-${id}.gba`,b);
    fs.writeFileSync(`${dir}/irq-boot-${id}.expect`,[dest,callbacks,0x03007100+id*4].join(" ")+"\n");
}
