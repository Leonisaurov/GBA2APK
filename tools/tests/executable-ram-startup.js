"use strict";
const fs=require("node:fs"),assert=require("node:assert/strict"),proof=require("../crt-resource-audit");
const dir=process.argv[2],ROM=0x08000000;
for(let i=0;i<6;i++){
    const b=Buffer.alloc(0x1000),w=(p,v)=>b.writeUInt32LE(v>>>0,p),h=(p,v)=>b.writeUInt16LE(v,p);
    const entry=0x200+i*0x44,src=0x700+0xc0*i,veneers=entry+0x70,
        dst=i%2?0x02007200+i*128:0x03000a00+i*128,
        control=i<2?32:i===4?16:0x04000010,armValue=0x32+i,thumbValue=0x5a+i;
    w(0,0xea000000|((entry-8)>>2));b[0xb2]=0x96;
    const lit=(p,reg,q,v)=>{w(p,0xe59f0000|(reg<<12)|(q-p-8));w(q,v);};
    [ROM+src,dst,control].forEach((n,j)=>lit(entry+4*j,j,entry+64+4*j,n));
    w(entry+12,i<4?0xef0b0000:0xef0c0000);
    for(let slot=0;slot<2;slot++){
        const p=entry+16+12*slot,v=dst+(slot?33:0);
        lit(p,3,entry+76+4*slot,v);
        w(p+4,0xe1a0e00f); w(p+8,0xe12fff13);
    }
    w(entry+40,0xeafffffe);
    w(veneers,0x46c04778);w(veneers+4,0xe51ff004);w(veneers+8,dst);
    w(veneers+16,0xe7fd4778);w(veneers+20,0xe59fc000);w(veneers+24,0xe12fff1c);w(veneers+28,dst+33);
    w(src,0xe3a05000|armValue);w(src+4,0xe59f6004);w(src+8,0xe12fff1e);w(src+16,0x3456+i);
    w(src+20,0xfeed1234); // opaque data is not emitted even inside the installed span.
    [0xb510,0x2700|thumbValue,0xbc10,0xbc04,0x4710].forEach((x,j)=>h(src+32+2*j,x));
    assert.equal(proof.initializeRanges(b).length,0);
    const plan=proof.proveArmStartupBanks(b);
    assert.equal(plan.length,1);assert.deepEqual(plan[0].entryPoints,[dst,dst+33]);
    assert.deepEqual(plan[0].spans,[0,12,32,42]);assert.deepEqual(plan[0].literals,[16]);
    const wrong=Buffer.from(b);wrong.writeUInt32LE(dst+37,veneers+28);
    assert.equal(proof.proveArmStartupBanks(wrong).length,0);
    const escaped=Buffer.from(b);escaped.writeUInt32LE(0x6000000,entry+68);
    assert.equal(proof.proveArmStartupBanks(escaped).length,0);
    if(i>=4){
        const badFast=Buffer.from(b);badFast.writeUInt32LE(control+1,entry+72);
        assert.equal(proof.proveArmStartupBanks(badFast).length,0);
    }
    fs.writeFileSync(`${dir}/ram-${i}.gba`,b);
    fs.writeFileSync(`${dir}/ram-${i}.expect`,[dst,armValue,thumbValue,0x3456+i].join(" ")+"\n");
}
