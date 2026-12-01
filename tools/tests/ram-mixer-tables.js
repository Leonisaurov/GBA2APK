"use strict";
const assert=require("node:assert/strict"),{prepare}=require("../ram-mixer-tables"),ROM=0x08000000;
for(const [n,read,bridge,source] of [[3,0x230,0x298,0x500],[4,0x2aa,0x380,0x630]]){
    const rom=Buffer.alloc(0xa00),h=(p,v)=>rom.writeUInt16LE(v,p),w=(p,v)=>rom.writeUInt32LE(v>>>0,p),
        base=source-24*n,pool=(read+24)&~3,entry=source+20,ram=0x03000200+n*0x100;
    const sizes=Array.from({length:n},(_,i)=>32+16*n+64*i);
    [true,false,false,true,true,false,false,true].forEach((r,g)=>sizes.forEach((x,i)=>w(base-8*n+4*(g*n+i),x*(r?512:1))));
    w(entry,0xe92d4ff0);w(entry+4,0xe3a07000);w(entry+8,0xe3a08080);w(entry+16,0xe1a04002);
    w(entry+20,0xe8b10268);w(entry+0xa8,0xe7803004);w(entry+0xac,0xe480c004);
    [0x2120+n,0x5c69,0x0089,0x4a00|((pool-((read+2)&~3))/4),0x5852,0x9905+n].forEach((v,i)=>h(read-8+2*i,v));
    w(pool,ROM+base);
    const rel=bridge-read-8;h(read+4,0xf000|(rel>>12&2047));h(read+6,0xf800|(rel>>1&2047));
    h(bridge,0x4778);h(bridge+2,0xe7fd);w(bridge+4,0xe51ff004);w(bridge+8,ram+20);
    const bank={source:ROM+source,dest:ram,bytes:0x100,spans:[0,0xd0],instructions:[{offset:20,thumb:false}]};
    const proof=prepare(rom,[bank]);
    assert.deepEqual(proof.tables.get(ROM+base),sizes);
    assert.match(proof.sites.get(ROM+read),new RegExp(`R\\[1\\]==${(n-1)*4}\\?${sizes[n-1]}`));
    assert.equal(prepare(rom,[]).sites.size,0);
    assert.equal(prepare(rom,[{...bank,spans:[0,0xaf]}]).sites.size,0);
    for(const m of [
        x=>x.writeUInt32LE(0xe1a04003,entry+16),
        x=>x.writeUInt32LE(ram+24,bridge+8),
        x=>x.writeUInt32LE(512*(sizes[0]+1),source-4),
        x=>x.writeUInt16LE(0x0049,read-4),
        x=>x.writeUInt32LE(ROM+base+4,pool)
    ]){
        const bad=Buffer.from(rom);m(bad);assert.equal(prepare(bad,[bank]).sites.size,0);
    }
}
console.log("PASS mirrored mixer dimensions tied to relocated ARM consumers");
