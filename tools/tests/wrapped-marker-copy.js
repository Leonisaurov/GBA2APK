"use strict";
const fs=require("node:fs"),assert=require("node:assert/strict"),ROM=0x08000000,out=process.argv[2];
const scalar=require("../bounded-scalar-fields"),crt=require("../crt-resource-audit"),copy=require("../decimal-pair-copy").decimalPairCopy;
for(const [id,source,size,offset,text,head,srcBank,dest,dc,mc,v] of [
    [0,0xb20,96,80,"FLAG_END",0x1000,0x1700,0x03002800,0x1210,0x1340,0x1500],
    [1,0xb50,120,108,"WORD_321",0x1080,0x1810,0x02003500,0x1262,0x13d2,0x1580],
]){
    const b=Buffer.alloc(0x2300);fs.readFileSync(`${out}/reused-ascii-${id}.gba`).copy(b);
    const h=(p,v)=>b.writeUInt16LE(v,p),w=(p,v)=>b.writeUInt32LE(v>>>0,p),seq=(p,...a)=>a.forEach((v,i)=>h(p+2*i,v));
    const bl=(p,t)=>{const d=(t-p-4)>>1;seq(p,0xf000|((d>>11)&2047),0xf800|(d&2047));};
    const lit=(p,r,k,val)=>{h(p,0x4800|r<<8|((k-((p+4)&~3))>>>2));w(k,val);};
    const jump=(p,t)=>h(p,0xe000|((t-p-4)>>1&2047));
    const abi=scalar.armReferenceCopyBody(),table=head+0x80,pool=head+0xb0,refs=(mc+0x48)&~3,
        digits=0x1f00,done=mc+22,obj=0x02005800,slot=0x03006300;
    w(0,0xea000000|((head-8)>>2));b[0xb2]=0x96;
    [0xe28f4078,0xe8b40007,0xe3500000,0x1f0b0000,0x1afffffb].forEach((x,i)=>w(head+4*i,x));
    w(head+20,0xe59f2000|(pool-head-28));w(head+24,0xe12fff12);w(pool,(ROM+dc-2)|1);
    [ROM+srcBank,dest,0x84000000|abi.length,0,0,0].forEach((x,i)=>w(table+4*i,x));abi.forEach((x,i)=>w(srcBank+4*i,x));
    w(v,0xe7fd4778);w(v+4,0xe51ff004);w(v+8,dest+220);
    seq(dc-2,0xb0b4,0xae01,0x22c9,0x0030,0,0,0,0x2c63,0xd900,0,0);
    lit(dc+6,1,(dc+0x40)&~3,ROM+digits);bl(dc+8,v);jump(dc+16,mc);jump(dc+18,mc);
    for(let i=0;i<100;i++)b.write(String(i).padStart(2,"0"),digits+2*i);
    seq(mc,0x465b,0x6818,0,0x469c,0x2209,0,0x4460,0,0,0,0x4694,0xe7fe);
    lit(mc+4,3,refs,offset);lit(mc+10,1,refs+4,ROM+source);lit(mc+18,2,refs+8,offset-4);bl(mc+14,v);
    const banks=x=>crt.closedPlans(x,true).flatMap(g=>g.rows.flatMap(r=>r.bank?[r.bank]:[]));
    const prove=x=>copy(x,banks(x),scalar.inlineAllocatedAscii(x,banks(x)).plans);
    const p=prove(b);
    assert.equal(p.plans.length,1);assert.equal(p.markerPlans.length,1);assert.equal(p.sites.size,3);
    assert.ok(p.sites.get(dest+108).guard.includes("||"));assert.ok(p.sites.get(dest+136).guard.includes("||"));
    assert.equal(copy(b,banks(b),[]).markerPlans.length,0);
    for(const edit of [
        x=>x.writeUInt16LE(0x220a,mc+8),x=>x.writeUInt16LE(0x4468,mc+12),
        x=>x.writeUInt32LE(offset-4,refs),x=>x.writeUInt8(1,source+8),x=>x.writeUInt32LE(size,refs+8),
    ]){const x=Buffer.from(b);edit(x);assert.equal(prove(x).markerPlans.length,0);assert.equal(prove(x).plans.length,1);}
    fs.writeFileSync(`${out}/wrapped-marker-${id}.gba`,b);
    fs.writeFileSync(`${out}/wrapped-marker-${id}.expect`,[ROM+mc,ROM+done,obj,slot,size,offset,ROM+source,text].join(" ")+"\n");
    const attached=Buffer.from(b);attached.writeUInt32LE(ROM+srcBank+220,v+8);
    fs.writeFileSync(`${out}/wrapped-marker-${id}.ref`,attached);
}
console.log("PASS two relocated wrapper marker+decimal collision fixtures and ten static rejections");
