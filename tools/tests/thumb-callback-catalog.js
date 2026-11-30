"use strict";
const fs=require("fs"),assert=require("node:assert/strict"),api=require("../thumb-callback-catalog");
const [dir]=process.argv.slice(2),BASE=0x08000000;
for(const [id,loader,validator,table,count,dest] of [
    [0,0x280,0x310,0x500,4,0x02000400],[1,0x2c2,0x240,0x508,7,0x03000428]
]){
    const b=Buffer.alloc(0x900),h=(p,v)=>b.writeUInt16LE(v,p),w=(p,v)=>b.writeUInt32LE(v>>>0,p);
    function bl(p,to){
        const rel=to-p-4;
        h(p,0xf000|((rel>>12)&2047));h(p+2,0xf800|((rel>>1)&2047));
    }
    function ldr(p,reg,ref){h(p,0x4800|(reg<<8)|((ref-((p+4)&~3))/4));}
    const load=loader+6,ref1=loader+0x32&~3,ref2=validator+0x28;
    w(0,0xea00007e);b[0xb2]=0x96;
    w(0x200,0xe59f0000);w(0x204,0xe12fff10);w(0x208,BASE+0x221);
    ldr(0x220,0,0x230);w(0x230,dest);bl(0x222,loader);
    ldr(0x226,0,0x230);h(0x228,0x6803);h(0x22a,0x4718);
    h(loader,0x46f4);h(loader+2,0x2100|count);ldr(loader+4,2,ref1);
    h(load,0x6813);bl(load+2,validator);
    [0xc008,0x3204,0x3901,0xdcf8,0x4760].forEach((op,i)=>h(load+6+2*i,op));
    [0xb401,0x0e50,0xd105,0,0x4282,0xd301,0x0b90,0xd000,0x2300,0xbc01,0x4770]
        .forEach((op,i)=>h(validator+2*i,op));
    ldr(validator+6,0,ref2);w(ref1,BASE+table);w(ref2,BASE+table);
    const a=0x440+id*0x10,c=0x460+id*0x10;
    h(a,0x276a);h(a+2,0xe7fe);h(c,0x4770);h(c+2,0x46c0);
    const targets=Array.from({length:count},(_,i)=>BASE+(i%2?c:a)+1);
    targets.forEach((ptr,i)=>w(table+4*i,ptr));
    assert.deepEqual(api.inspect(b,load),{load:BASE+load,base:BASE+table,targets});
    for(const mutate of [
        x=>x.writeUInt16LE(0x2101,loader+2),x=>x.writeUInt16LE(0x2141,loader+2),
        x=>x.writeUInt16LE(0xd1f8,load+12),x=>x.writeUInt16LE(0x3208,load+8),
        x=>x.writeUInt16LE(0xc004,load+6),x=>x.writeUInt16LE(0x4770,validator+2),
        x=>x.writeUInt32LE(BASE+table+4,ref2),x=>x.writeUInt32LE(BASE+table+2,ref1),
        x=>x.writeUInt32LE(BASE+a,table),x=>x.writeUInt32LE(BASE+0xb9,table),
        x=>x.writeUInt32LE(BASE+ref1+1,table),x=>x.writeUInt32LE(BASE+load+1,table),
        x=>x.writeUInt32LE(BASE+table+1,table),x=>x.writeUInt16LE(0xffff,c)
    ]){
        const bad=Buffer.from(b);mutate(bad);assert.equal(api.inspect(bad,load),null);
    }
    fs.writeFileSync(`${dir}/callbacks-${id}.gba`,b);
    fs.writeFileSync(`${dir}/callbacks-${id}.expect`,[BASE+table,dest,...targets].join(" ")+"\n");
}
console.log("PASS two relocated callback catalogs and 28 rejecting mutations");
