"use strict";
const fs=require("node:fs"),assert=require("node:assert/strict"),ROM=0x08000000,out=process.argv[2];
const A=require("../gbfs-archive-lookup").classicGbfsLookup,M=require("../gbfs-member-lookup").classicGbfsMembers,
    C=require("../gbfs-effect-catalog").gbfsEffectCatalog;
const arc=0x2600,effect=arc+0x70,bank=arc+0x400;
for(const [id,source,base,tag,ids] of [
    ["odd","one",0x1280,0x51,[2,1,0,4,3]],["even","two",0x14c0,0x6b,[1,2,0,3]],
]){
    const b=fs.readFileSync(out+"/gbfs-effect-"+source+".gba"),imp=base+0x280,stub=base+0x400,
        refs=imp+0x1f0,alloc=stub+2,l2=[2],l3=[1,0],groups=[ids,l2,l3];
    const h=(p,v)=>b.writeUInt16LE(v,p),w=(p,v)=>b.writeUInt32LE(v>>>0,p);
    const seq=(p,...v)=>v.forEach((n,j)=>h(p+2*j,n));
    const bl=(p,z)=>{const d=(z-p-4)>>1;seq(p,0xf000|((d>>11)&2047),0xf800|(d&2047));};
    const lit=(p,reg,q,k)=>{
        const d=q-((p+4)&~3);assert.equal(d&3,0);assert.ok(d>=0&&d<=1020);
        h(p,0x4800|reg<<8|d>>>2);w(q,k);
    };
    const nSamples=5,nModules=3,nn=nSamples+nModules,header=12+nn*4,len=header+24*nn;
    w(arc+16,0x400+len);w(arc+88,len);h(bank,nSamples);h(bank+2,nModules);
    for(let j=0;j<nn;j++){
        const z=header+24*j;w(bank+12+4*j,z);w(bank+z,16);
        b[bank+z+4]=j<nSamples?1:0;b[bank+z+5]=24;
    }
    const words=[tag,...groups.flatMap(g=>[g.length,...g])];
    w(arc+56,words.length*4);words.forEach((v,i)=>w(effect+4*i,v));
    const outer=base+0x230;
    lit(base-6,1,outer,ROM+0xd40);lit(base+12,1,outer+4,ROM+0xd40);
    lit(base+34,1,outer+8,ROM+0xd20);lit(base+58,1,outer+12,ROM+0xd40);
    lit(imp+6,1,refs,ROM+0xd20);lit(imp+40,0,refs+4,0x02000700);
    seq(imp+110,
        0xa814,0x0019,0x4698,0,0,0,0xa814,0x0019,0x4699,0,
        0,0x0001,0x0028,0,0,0,0x0028,0,0,0x9e01,
        0x0001,0x0030,0,0,0x0030,0,0,0x0028,0,0,
        0xa814,0,0,0x4643,0x2b00,0xdd1b,0x2348,0x4453,0x0027,0x9404,
        0x2600,0x469b,0x4654,0xcf08,0x469a,0x200c,0,0,0x4653,0x4659,
        0x6083,0,0,0x6d23,0x3601,0x3301,0x6523,0x45b0,0xd1ef,0x4643,
        0x46a2,0x9c04,0x009b,0x18e4,0xcc08,0xa814,0x0019,0x4698,0,0,
        0x4649,0xa814,0,0,0x0001,0x0028,0,0,0,0x0028,
        0,0,0x9e01,0x0001,0x0030,0,0,0x0030,0,0,
        0x0028,0,0,0xa814,0,0,0x2354,0x4453,0x4699,0x2600,
        0x4643,0x42b3,0xdc01,0,0,0x4657,0xcc08,0x469a,0x200c,0,
        0,0x4653,0x4649,0x6083,0,0,0x6dfb,0x3601,0x3301,0x65fb,
        0x45b0,0xd1ef,0x46ba,0,0,0xe7fe);
    lit(imp+120,3,refs+8,ROM+0xd40);
    lit(imp+140,1,refs+12,ROM+0xd40);
    lit(imp+266,1,refs+16,ROM+0xd40);
    for(const rel of [116,128,136,144,154,160,166,172,212,246,254,262,270,280,286,292,298,316,338,356])
        bl(imp+rel,stub);
    for(const rel of [202,328])bl(imp+rel,alloc);
    h(stub,0x4770);h(alloc,0x4770);
    seq(imp+398,0x2200,0x0011,0x58a6,0x3101,0x5086,0x3204,0x428b,0xd1f9,0xe763);
    const model=x=>C(x,M(x,A(x))),r=model(b);
    assert.equal(r.plans.length,1);
    assert.deepEqual(r.plans[0].listCounts,groups.map(a=>a.length));
    const work=[72,108,196,238,322,402];
    for(const rel of work)assert.ok(r.sites.has(ROM+imp+rel),rel);
    assert.equal(r.sites.has(ROM+imp+100),id==="odd");
    for(const [target,mutate] of [
        [[72,108,196,238,322,402],x=>x.writeUInt16LE(0xce08,imp+72)],
        [[196,238,322],x=>x.writeUInt16LE(0xcf04,imp+196)],
        [[196,238,322],x=>x.writeUInt16LE(0xcc04,imp+322)],
        [[196,238,322],x=>x.writeUInt16LE(0xd1ee,imp+352)],
        [[196,238,322],x=>x.writeUInt16LE(x.readUInt16LE(imp+330)+1,imp+330)],
        [[402],x=>x.writeUInt16LE(0xe764,imp+414)],
    ]){
        const x=Buffer.from(b);mutate(x);const result=model(x);
        assert.ok(target.every(rel=>!result.sites.has(ROM+imp+rel)));
    }
    fs.writeFileSync(`${out}/gbfs-lists-${id}.gba`,b);
    fs.writeFileSync(`${out}/gbfs-lists-${id}.expect`,[
        ROM+imp,ROM+effect,ROM+stub,ROM+alloc,...groups.map(g=>g.join(",")),
    ].join(" ")+"\n");
}
console.log("PASS odd/even catalog sample lists, both module groups and independent changed-code guards");
