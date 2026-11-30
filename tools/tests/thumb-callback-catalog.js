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
    const setter=0x610+id*0x34,caller=setter+0x14,reader=setter+0x2c,target=setter+0x68,thunk=reader+0x28;
    const disp=id?12:20,reg=id?5:3,delta=disp/4<<6;
    ldr(setter,1,setter+8);w(setter+8,dest);h(setter+2,0x6008|delta);h(setter+4,0x4770);
    ldr(caller,0,caller+16);w(caller+16,BASE+target+1);bl(caller+2,setter);
    ldr(reader,reg,reader+0x20);w(reader+0x20,dest);
    if(id)[0x6a29,0x2900,0xd002,0x6808,0x3001,0x6008].forEach((x,i)=>h(reader+2+2*i,x));
    const get=reader+(id?14:2);
    h(get,0x6800|(reg<<3)|delta);h(get+2,0x2800);h(get+4,0xd001);bl(get+6,thunk);
    h(thunk,0x4700);h(target,0xb500);h(target+2,0x2778+id);h(target+4,0xbd00);
    assert.deepEqual([...api.discoverSetterTargets(b)],[BASE+target+1]);
    for(const mutation of [x=>x.writeUInt16LE(0x4708,thunk),x=>x.writeUInt32LE(dest+4,reader+0x20),
        x=>x.writeUInt32LE(BASE+target,caller+16)]){
        const altered=Buffer.from(b);mutation(altered);assert.equal(api.discoverSetterTargets(altered).size,0);
    }
    const swap=0x750+4*id,paired=0x778+4*id,publisher=0x7b0+4*id,second=0x7e0+4*id;
    ldr(swap,1,swap+20);w(swap+20,dest);
    [0x6048,0x2087,0x00c0,0x1809,0x2000,0x7008,0x4770].forEach((x,i)=>h(swap+2+2*i,x));
    ldr(paired,4,paired+28);w(paired+28,dest);
    for(let n=0;n<2;n++){
        const at=paired+2+10*n;h(at,0x6820|n*64);h(at+2,0x2800);h(at+4,0xd001);bl(at+6,thunk);
    }
    ldr(publisher,0,publisher+16);w(publisher+16,BASE+second+1);bl(publisher+2,swap);
    h(second,0xb500);h(second+2,0x2781+id);h(second+4,0xbd00);
    assert.deepEqual([...api.discoverSetterTargets(b)],[BASE+target+1,BASE+second+1]);
    const badSwap=Buffer.from(b);badSwap.writeUInt16LE(0x7088,swap+12);
    assert.deepEqual([...api.discoverSetterTargets(badSwap)],[BASE+target+1]);
    fs.writeFileSync(`${dir}/callbacks-${id}.gba`,b);
    fs.writeFileSync(`${dir}/callbacks-${id}.expect`,[BASE+table,dest,...targets,BASE+target+1,0x78+id,BASE+second+1,0x81+id].join(" ")+"\n");
}
console.log("PASS two relocated callback catalogs and 28 rejecting mutations");
