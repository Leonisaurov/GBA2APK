"use strict";
const assert=require("node:assert/strict"),{prepare}=require("../thumb-enum-tables");
const ROM=0x08000000;
for(const [bits,reader,writer,table,base,index,out] of [
    [2,0x200,0x350,0x490,2,1,1],[3,0x2a2,0x3c2,0x674,3,6,5]
]){
    const rom=Buffer.alloc(0x800),count=1<<bits,data=Array.from({length:count},(_,i)=>(i+1)%count);
    const h=(p,v)=>rom.writeUInt16LE(v,p),w=(p,v)=>rom.writeUInt32LE(v,p);
    data.forEach((x,i)=>w(table+4*i,x));
    const cmp=0x4280|out,store=0x6140|(7<<3)|out;
    for(const [at,end] of [[reader,cmp],[writer,store]]){
        const pool=(at+24)&~3,lit=at+6;
        h(at,0x1c00|(4<<3)|index);
        h(at+2,((32-bits)<<6)|(index<<3)|index);
        h(at+4,0x0800|((30-bits)<<6)|(index<<3)|index);
        h(lit,0x4800|(base<<8)|((pool-((lit+4)&~3))/4));w(pool,ROM+table);
        h(at+8,0x5800|(index<<6)|(base<<3)|out);
        h(at+10,end);h(at+12,0xd102);
    }
    const proof=prepare(rom);
    assert.deepEqual([...proof.tables],[[ROM+table,data]]);
    assert.deepEqual([...proof.sites.keys()],[ROM+reader+8,ROM+writer+8]);
    assert.match(proof.sites.get(ROM+reader+8),new RegExp(`R\\[${index}\\]==${4*(count-1)}`));
    for(const mutate of [
        r=>r.writeUInt16LE(0x4280,writer+10),
        r=>r.writeUInt16LE(0x46c0,reader+12),
        r=>r.writeUInt16LE(0x0800|((31-bits)<<6)|(index<<3)|index,writer+4),
        r=>r.writeUInt32LE(count,table+4),
        r=>r.writeUInt32LE(ROM+table+2,(reader+24)&~3),
    ]){
        const bad=Buffer.from(rom);mutate(bad);assert.equal(prepare(bad).sites.size,0);
    }
}
console.log("PASS relocated bounded enum tables with independent compare and store, and rejecting mutations");
for(const [f,list,slot,values] of [
    [0x220,0x482,0x02000510,[0x101,0x205,0x0012,0xffff]],
    [0x2a2,0x674,0x03003190,[0x1901,0x03,0x0312,0x225,0xffff]]
]){
    const rom=Buffer.alloc(0x900),h=(p,v)=>rom.writeUInt16LE(v,p),w=(p,v)=>rom.writeUInt32LE(v,p),
        pool=(f+48)&~3,ref=(p,reg,q)=>h(p,0x4800|(reg<<8)|((q-((p+4)&~3))/4));
    [0xb510,0,0x2100,0x5641,0x0209,0x7840,0x0600,0x1600,0x1840,0x0400,0x0c03,0,
        0x8810,0,0x4288,0xd012,0x1c0c,0x1c11,0x8810,0x4298,0xd108,0x2001,0xe00c].forEach((v,i)=>h(f+2*i,v));
    [0x3102,0x3202,0x8808,0x42a0,0xd1ee,0x2000,0xbc10,0xbc02,0x4708].forEach((v,i)=>h(f+60+2*i,v));
    for(const [d,reg,j,v] of [[2,0,0,slot],[22,2,4,ROM+list],[26,1,8,65535]]){
        ref(f+d,reg,pool+j);w(pool+j,v);
    }
    values.forEach((x,i)=>h(list+2*i,x));
    const proof=prepare(rom);
    assert.deepEqual(proof.memberships.get(ROM+list),values);
    assert.deepEqual([...proof.sites.keys()],[24,36,64].map(d=>ROM+f+d));
    for(const m of [x=>x.writeUInt16LE(0xff00,list+2*values.length-2),
        x=>x.writeUInt16LE(0x8811,f+36),x=>x.writeUInt32LE(0x04000000,pool),
        x=>x.writeUInt16LE(0xd1ef,f+68),x=>x.writeUInt16LE(values[0],list+2)]){
        const bad=Buffer.from(rom);m(bad);assert.equal(prepare(bad).memberships.size,0);
    }
}
console.log("PASS sentinel-terminated composite IDs with bounded halfword reads");
