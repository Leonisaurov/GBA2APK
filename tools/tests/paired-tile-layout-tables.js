"use strict";
const a=require("node:assert/strict"),fs=require("node:fs"),dir=process.argv[2],
    prove=require("../bounded-scalar-fields").pairedTileLayoutTables,ROM=0x08000000;
for(const [id,entry,pa,pb,index,rA,rB,prod,mult,coord,obj,out,values,threshold] of [
    [0,0x244,0x65a,0x784,1,3,4,3,4,2,6,0,[1,2,1,2],2],
    [1,0x2aa,0x72e,0x83a,5,6,2,0,4,7,3,1,[2,4,8,1,8,4,1,2],4]
]){
    const b=Buffer.alloc(0xa00),w=(p,v)=>b.writeUInt32LE(v>>>0,p),h=(p,v)=>b.writeUInt16LE(v,p);
    const ops=(p,v)=>v.forEach((op,i)=>h(p+2*i,op)),pool=0x520,ram=0x02001900;
    const lit=(p,r,q)=>h(p,0x4800|r<<8|(q-((p+4)&~3))/4),p=entry+14;
    w(0,0xea00007e);b[0xb2]=0x96;w(0x200,0xe59fc000);w(0x204,0xe12fff1c);w(0x208,ROM+entry+1);
    w(pool,ram);w(pool+4,ROM+pa);w(pool+8,ROM+pb);
    lit(entry,obj,pool);
    ops(entry+2,[0x205a|coord<<8,0x8a00|obj<<3|index,0x2800|index<<8|threshold,
        0xd301,0x2008|mult<<8,0xe000]);
    // Place the two branches and shared geometry calculation as in ordinary Thumb.
    h(entry+14,0x2002|mult<<8);
    const q=p+2;
    h(q,0x0040|index<<3|index);lit(q+2,rA,pool+4);
    ops(q+4,[0x5a00|index<<6|rA<<3|prod,0x4340|mult<<3|prod]);
    lit(q+8,rB,pool+8);
    ops(q+10,[0x5a00|index<<6|rB<<3|index,0x4000|coord<<3|index,
        0x0140|index<<3|index,0x1800|index<<6|prod<<3|out,0xe7fe]);
    for(let i=0;i<values.length;i++){
        h(pa+2*i,values[i]);h(pb+2*i,32*values[i]-1);
    }
    h(pa+2*values.length,0xaee1);h(pb+2*values.length,0x5571);
    const r=prove(b);a.equal(r.count,1);a.deepEqual([...r.sites.keys()],[ROM+q+4,ROM+q+10]);
    for(const change of [
        x=>x.writeUInt16LE(0x46c0,q+6),
        x=>x.writeUInt16LE(32*values[1]+1,pb+2),
        x=>x.writeUInt16LE(0x46c0,entry+6),
        x=>x.writeUInt16LE(32*values[0]-1,pb+2*values.length),
        x=>x.writeUInt32LE(ROM+pa,pool+8)
    ]){
        const altered=Buffer.from(b);change(altered);a.equal(prove(altered).count,0);
    }
    fs.writeFileSync(dir+"/paired-layout-"+id+".gba",b);
    fs.writeFileSync(dir+"/paired-layout-"+id+".expected",[ram,out,threshold,ROM+pa,ROM+pb,...values].join(" ")+"\n");
}
console.log("PASS independent 4- and 8-entry layout pairs; 10 incoherent alternatives rejected");
