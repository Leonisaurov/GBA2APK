"use strict";
const fs=require("node:fs"),assert=require("node:assert/strict"),{prepareGray}=require("../palette-buffer-copy");
const dir=process.argv[2],ROM=0x08000000;
for(const [id,fn,base] of [[0,0x340,0x59b],[1,0x3a8,0x755]]){
    const b=Buffer.alloc(0x900),h=(p,v)=>b.writeUInt16LE(v,p),w=(p,v)=>b.writeUInt32LE(v>>>0,p),
        seq=(p,a)=>a.forEach((x,j)=>h(p+2*j,x));
    const entry=0x220,pool=fn+0x70,d=fn-entry-4;
    w(0,0xea00007e);b[0xb2]=0x96;
    w(0x200,0xe59f7000);w(0x204,0xe12fff17);w(0x208,ROM+entry+1);
    seq(entry,[0xf000|((d>>12)&2047),0xf800|(d>>1&2047),0x277a,0xe7fe]);
    seq(fn,[0xb5f0,0x1c04,0x0409,0x0c09,0x2900,0xd023,0x261f,
        0x4f00|((pool-((fn+18)&~3))/4),0x1c0d,0x8821,0x221f,0x400a,
        0x0409,0x0d4b,0x4033,0x0e89,0x4031,0x204c,0x4342,0x2097,0x4358,0x1812,0x00c8,0x1a40,0x0080,0x1840,
        0x1812,0x1212,0x2a1f,0xd900,0x221f,0x19d0,0x7802,0x0290,0x0151,0x4308,0x4310,0x8020,0x3402,0x3d01,
        0x2d00,0xd1de,0xbcf0,0xbc01,0x4700]);
    w(pool,ROM+base);for(let i=0;i<32;i++)b[base+i]=[0,5,11,16,21,27,31][Math.floor(i/5)];
    assert.equal(prepareGray(b).get(ROM+fn+64),`R[2]=g.quantizedLuma(R[0],0x${(ROM+base).toString(16)});`);
    for(const m of [x=>x[base+15]=31,x=>x.writeUInt32LE(ROM+0x8ff,pool),
        x=>x.writeUInt16LE(0x2096,fn+38),x=>x.writeUInt16LE(0x7812,fn+64)]){
        const bad=Buffer.from(b);m(bad);assert.equal(prepareGray(bad).size,0);
    }
    fs.writeFileSync(`${dir}/luma-palette-${id}.gba`,b);
    fs.writeFileSync(`${dir}/luma-palette-${id}.expect`,[ROM+base].join(" ")+"\n");
}
console.log("PASS two formula-derived luma consumers and 8 rejecting mutations");
