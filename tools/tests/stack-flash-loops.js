"use strict";
const fs=require("node:fs"),assert=require("node:assert/strict"),api=require("../stack-flash-loops");
const [dir]=process.argv.slice(2),ROM=0x08000000;
const types=[
    [0xb510,0x1c04,0x1e53,0x2a00,0xd008,0x2201,0x4252,0x7820,0x7008,0x3401,
        0x3101,0x3b01,0x4293,0xd1f8,0xbc10,0xbc01,0x4700,0],
    [0xb530,0x1c05,0x1c0b,0x1e54,0x2a00,0xd00c,0x2201,0x4252,0x7819,0x7828,
        0x3501,0x3301,0x4281,0xd001,0x1e58,0xe003,0x3c01,0x4294,0xd1f4,0x2000,0xbc30,0xbc02,0x4708,0]
];
for(const [i,p,leaf] of [[0,0x2c0,0x50c],[1,0x344,0x5cc]]){
    const b=Buffer.alloc(0xb00),w=(p,v)=>b.writeUInt32LE(v>>>0,p),h=(p,v)=>b.writeUInt16LE(v,p);
    const ops=(p,a)=>a.forEach((v,i)=>h(p+2*i,v));
    const branch=(p,to)=>h(p,0xe000|(((to-p-4)>>1)&2047));
    const bl=(p,to)=>{const x=to-p-4;h(p,0xf000|((x>>12)&2047));h(p+2,0xf800|((x>>1)&2047));};
    const lit=(p,r,at,v)=>{h(p,0x4800|(r<<8)|((at-((p+4)&~3))/4));w(at,v);};
    const source=0x0e000120+16*i,output=0x02002ae0+0x100*i,count=0x03000500+16*i,
        ram=0x03000504+16*i,sp=0x03007100-0x100*i,size=types[i].length*2;
    w(0,0xea00007e);b[0xb2]=0x96;
    w(0x200,0xe59f7000);w(0x204,0xe12fff17);w(0x208,ROM+0x221);
    ops(0x220,[0xb500,0xb090]);branch(0x224,p);
    const pool=(p+20)&~3;
    ops(p,[0,0x2001,0x4043,0x466a,0,0,0x1a40,0x03c0,0xe010]);
    lit(p,3,pool,ROM+leaf+1);lit(p+8,0,pool+4,ROM+leaf+size+1);lit(p+10,1,pool,ROM+leaf+1);
    const site=p+40,ret=site+18;
    ops(site,[0x8818,0x8010,0x3302,0x3202,0x1e48,0x0400,0x0c01,0x2900,0xd1f6]);
    ops(ret,[0x466b,0x3301,0,0x6800,0,0,0x7812,0,0,0x2765,0xe7fe,0x4718]);
    const pool2=(ret+0x24)&~3;
    lit(ret+4,0,pool2,ram);lit(ret+8,1,pool2+4,output);lit(ret+10,2,pool2+8,count);
    bl(ret+14,ret+22);ops(leaf,types[i]);
    const check=x=>[...api.prepare(x).kinds];
    assert.deepEqual(check(b),[i]);
    for(const m of [
        x=>x.writeUInt16LE(0x3502,site+4),x=>x.writeUInt16LE(0x4a00,ret+4),
        x=>x.writeUInt16LE(0x47f0,leaf+size-2),x=>x.writeUInt32LE(ROM+leaf+size+3,pool+4),
        x=>x.writeUInt16LE(0xbc03,leaf+size-6),x=>x.writeUInt16LE(0x47f0,leaf+6)
    ]){const bad=Buffer.from(b);m(bad);assert.deepEqual(check(bad),[]);}
    fs.writeFileSync(`${dir}/stack-loops-${i}.gba`,b);
    fs.writeFileSync(`${dir}/stack-loops-${i}.expect`,[i,source,output,sp,count,ram].join(" ")+"\n");
}
console.log("PASS independently relocated Flash copy/verify and 12 rejecting mutations");
