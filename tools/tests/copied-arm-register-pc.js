"use strict";
const assert=require("node:assert/strict"),{classify}=require("../cpuset-bank-audit");
for(const [src,dest,r,site,land,amount,constant,sub] of [
    [0x480,0x03001200,6,4,28,2,4,false],
    [0x900,0x02002200,8,24,16,1,8,true],
]){
    const op=(sub?0x104ff000:0x108ff000)|(amount<<7)|r,producer=0xe3a00000|r<<12|constant;
    const b=Buffer.alloc(0x1200),write=(at,v)=>b.writeUInt32LE(v>>>0,src+at);
    write(site-4,producer);write(site,op);write(site+4,0xe12fff1e);write(land,0xe12fff1e);
    const bank={source:0x08000000+src,dest,bytes:40,entryPoints:[dest+site-4]};
    const x=classify(b,bank,true);
    assert.deepEqual(x.findings,[]);
    assert(x.entries.includes(dest+land));
    assert.deepEqual(x.instructions.map(q=>q.offset).sort((a,b)=>a-b),[site-4,site,site+4,land].sort((a,b)=>a-b));
    function mutation(at,v){const m=Buffer.from(b);m.writeUInt32LE(v>>>0,src+at);return m;}
    for(const m of [mutation(site-4,producer^0x1000),mutation(site-4,producer^0x10000000),
        mutation(site,op|0x00100000),mutation(site,(op&~0x0fe0)|0x60),mutation(site,op|0x10),
        mutation(site-4,producer|0xff),mutation(site,(op&~15)|15),mutation(site-4,(producer&~255)|0x402)]){
        assert(classify(m,bank,true).findings.length);
    }
    for(const roots of [[...bank.entryPoints,dest+site],[dest+site,...bank.entryPoints]])
        assert(classify(b,{...bank,entryPoints:roots}).findings.length,"root bypassed MOV");
}
console.log("PASS copied ARM PC arithmetic with proven shifted register; twenty refusals");
