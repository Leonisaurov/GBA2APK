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
    const stub=0x740+id*0x20,native=0x7a0+id*0x20,timer=0x840+id*0x20,output=stub+20;
    const seq=(p,ops)=>ops.forEach((op,i)=>h(p+2*i,op));
    const setLit=(p,r,slot,value)=>{h(p,0x4800|r<<8|((slot-((p+4)&~3))/4));w(slot,value);};
    const link=(p,d)=>{const delta=d-p-4;seq(p,[0xf000|((delta>>12)&2047),0xf800|((delta>>1)&2047)]);};
    h(stub,0xb500);setLit(stub+2,0,stub+16,ROM+output);seq(stub+4,[0x6801,0x2001+id]);link(stub+8,native);
    seq(stub+12,[0xbc01,0x4700]);w(output,callbacks+4*(6+id));
    seq(native,[0xb500,0x1c0a,0x0600,0x0e01,0x2903,0xd813]);
    setLit(native+12,0,native+36,0x030028a0);h(native+14,0x7001);
    setLit(native+16,1,native+40,0x030028a4);seq(native+18,[0x7800,0x0080]);
    setLit(native+22,3,native+44,0x04000100);seq(native+24,[0x18c0,0x6008]);
    setLit(native+28,0,native+48,ROM+timer+1);seq(native+30,[0x6010,0x2000,0xe008]);
    seq(native+52,[0x2001,0xbc02,0x4708]);
    h(timer,0xb500);setLit(timer+2,1,timer+32,0x030028b0);
    seq(timer+4,[0x8808,0x2800,0xd008,0x8808,0x3801,0x8008,0x0400,0x2800,0xd102]);
    setLit(timer+22,1,timer+36,0x030028b4);seq(timer+24,[0x2001,0x7008,0xbc01,0x4700]);
    assert.deepEqual(api.inspect(b,run).callbackTargets,[ROM+0x341,ROM+timer+1]);
    for(const mutation of [
        x=>x.writeUInt16LE(0x6800,stub+4),x=>x.writeUInt16LE(0x2004,stub+6),
        x=>x.writeUInt32LE(callbacks+56,output),x=>x.writeUInt32LE(callbacks+1,output),
        x=>x.writeUInt16LE(0x2904,native+8),x=>x.writeUInt32LE(0x04000200,native+44),
        x=>x.writeUInt16LE(0x6000,native+30),x=>x.writeUInt32LE(ROM+timer,native+48),
        x=>x.writeUInt16LE(0x8000,timer+14),x=>x.writeUInt32LE(0x030028b1,timer+32),
        x=>x.writeUInt32LE(callbacks,timer+36),x=>x.writeUInt32LE(0x030028b1,timer+36)
    ]){
        const bad=Buffer.from(b);mutation(bad);
        assert.deepEqual(api.inspect(bad,run).callbackTargets,[ROM+0x341]);
    }
    fs.writeFileSync(`${dir}/irq-boot-${id}.gba`,b);
    fs.writeFileSync(`${dir}/irq-boot-${id}.expect`,[dest,callbacks,0x03007100+id*4].join(" ")+"\n");
}

console.log("PASS timer callback output bound to the copied IRQ table: 2 relocations, 24 mutation rejections");
