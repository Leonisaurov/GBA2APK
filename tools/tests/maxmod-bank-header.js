"use strict";
const fs=require("node:fs"),assert=require("node:assert/strict"),ROM=0x08000000,out=process.argv[2];
const A=require("../gbfs-archive-lookup").classicGbfsLookup,M=require("../gbfs-member-lookup").classicGbfsMembers,
    C=require("../gbfs-effect-catalog").gbfsEffectCatalog;
const arc=0x2600,effect=arc+0x70,bank=arc+0x400;
for(const [id,base,marker,samples,modules,groups] of [
    ["one",0x1280,0x51,3,2,[[1,2],[1],[0]]],
    ["two",0x14c0,0x6b,5,3,[[2,3,4],[2],[0,1]]],
]){
    const b=fs.readFileSync(out+"/gbfs-effect-"+id+".gba"),p=base+40,setup=p+30,q=setup+26,stub=base+0x400,
        ref=(p+0x110)&~3,stop=q+16;
    const h=(o,v)=>b.writeUInt16LE(v,o),w=(o,v)=>b.writeUInt32LE(v>>>0,o),seq=(o,...v)=>v.forEach((n,i)=>h(o+2*i,n));
    const lit=(o,r,k,v)=>{h(o,0x4800|(r<<8)|((k-((o+4)&~3))>>2));w(k,v);};
    const bl=(o,t)=>{const d=(t-o-4)>>1;seq(o,0xf000|((d>>11)&2047),0xf800|(d&2047));};
    const count=samples+modules,prefix=12+4*count,len=prefix+24*count;
    w(arc+16,0x400+len);w(arc+88,len);h(bank,samples);h(bank+2,modules);
    for(let j=0;j<count;j++){
        const off=prefix+24*j;w(bank+12+4*j,off);w(bank+off,16);b[bank+off+4]=j<samples?1:0;b[bank+off+5]=24;
    }
    const data=[marker,...groups.flatMap(g=>[g.length,...g])];
    w(arc+56,data.length*4);data.forEach((n,j)=>w(effect+4*j,n));
    seq(setup,0x2181,0x9e03,0x2001,0x0109,0x69b4,0,0,0,0x61f0,0x469b,0x2800,0xd100,
        0xe005,0x8822,0x9903,0x620c,0x624a,0x8862,0x628a,0,0x4693,0xe7fe);
    bl(setup+10,stub);lit(setup+14,3,ref,0x03005400);lit(q+12,2,ref+4,0x03005480);
    const inspect=x=>C(x,M(x,A(x))),result=inspect(b);
    assert.deepEqual(result.headerPlans,[{address:ROM+bank,sampleSite:ROM+q,moduleSite:ROM+q+8,samples,modules}]);
    const checks=[
        x=>x.writeUInt16LE(0x6974,setup+8),x=>x.writeUInt16LE(0x6170,setup+16),
        x=>x.writeUInt16LE(0xd000,setup+22),x=>x.writeUInt16LE(0x8872,q),
        x=>x.writeUInt16LE(0x628a,q+6),x=>x.writeUInt16LE(0x88a2,q+8),
        x=>x.writeUInt32LE(0,bank+4),x=>x.writeUInt32LE(4,bank+12),
        x=>x.writeUInt8(6,bank+prefix+4),x=>x.writeUInt32LE(len,bank+prefix),
    ];
    for(const bad of checks){const x=Buffer.from(b);bad(x);assert.equal(inspect(x).headerPlans.length,0);}
    const save=(id,negative)=>{
        fs.writeFileSync(`${out}/maxmod-header-${id}.gba`,b);
        fs.writeFileSync(`${out}/maxmod-header-${id}.expect`,[ROM+q,ROM+stop,ROM+bank,samples,modules,negative].join(" ")+"\n");
    };
    save(id,0);
    if(id==="one"){h(q+8,0x88a2);save("reject",1);}
}
console.log("PASS independently relocated Maxmod header consumers and 20 recognizer negatives");
