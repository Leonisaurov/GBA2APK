"use strict";
const assert=require("node:assert/strict"),{maxmodEventSites}=require("../cpuset-bank-audit");
const prologue=[
    0xe92d4ff0,0xe3a07001,0xe3a0e000,0xe3a08028,0xe5903014,0xe5d34001,0xe59f310c,0xe5901024,
    0xe5936000,0xe59f3104,0xe5d0c018,0xe5831004,0xe59f30fc,0xe1a0c2ac,0xe00cc007,0xe5d35000,
    0xe38cc010,0xe1a09001,0xe4d92001,0xe212307f,0x0a00002e,0xe2433001,0xe20330ff,0xe1550003,
    0x9a00002f,0xe18ee317,0xe0236398,0xe3120080,0x15d12001,0x15c32001,0xe5d3a001,0x12819002,
    0xe21a2001,0x0a000007,0xe4d92001,0xe35200fe,0x03a02080,0x0a000003,0xe35200ff,0x15c32016,
    0x03a02040,0x13a02000,0xe31a0002,0x01a01009,0x0a000009,0xe3520000,0xe2891001,0x1a000006,
    0xe5d99000,0xe1540009,0x33a09000,0xe5d3b009,0xe15b0009,0x11a0200c,0xe5c39009,0xe31a0004,
    0x14d19001,0x15c39003,0xe31a0008,0x0a000004,0xe5d19000,0xe5c39004,0xe5d19001,0xe5c39005,
    0xe2811002,0xe182222a,0xe5c32008,0xeaffffcc,0xe5809024
];
for(const [base,entry,dest] of [[0x200,0x14,0x03000640],[0x488,0x20,0x030002b8]]){
    const ROM=0x08000000,image=Buffer.alloc(0x800);
    prologue.forEach((ins,i)=>image.writeUInt32LE(ins,base+entry+i*4));
    const instructions=prologue.map((_,i)=>({offset:entry+i*4,width:4,thumb:false}));
    const bank={source:ROM+base,dest,bytes:entry+0x120,instructions};
    const sites=maxmodEventSites(image,[bank]);
    const fields=["control","mask","note","instrument","volume","effect","parameter"],relative=[0x48,0x70,0x88,0xc0,0xe0,0xf0,0xf8];
    assert.deepEqual(sites.map(s=>s.field),fields);
    for(const [i,s] of sites.entries()){
        assert.equal(s.romAddress,ROM+base+entry+relative[i]);
        assert.equal(s.address,dest+entry+relative[i]);
        assert.equal(s.bankSource,ROM+base);assert.equal(s.bankDest,dest);
        assert.equal(s.condition,i===1||i===4?1:14);
        assert.equal(s.writeback,[0,2,4].includes(i)?1:0);
    }
    for(const word of [9,24,27,28,55,56,63,68]){
        const altered=Buffer.from(image),p=base+entry+4*word;
        altered.writeUInt32LE((altered.readUInt32LE(p)^1)>>>0,p);
        assert.equal(maxmodEventSites(altered,[bank]).length,0);
    }
    assert.equal(maxmodEventSites(image,[{...bank,source:bank.source+4}]).length,0);
    assert.equal(maxmodEventSites(image,[{...bank,instructions:instructions.filter(i=>i.offset!==entry+0x88)}]).length,0);
    assert.equal(maxmodEventSites(image,[{...bank,instructions:instructions.concat({offset:entry+0xe0,width:2,thumb:true})}]).length,0);
}
console.log("PASS seven exact Maxmod event site roles, two copied owners and negative CSR/control/opcode signatures");
