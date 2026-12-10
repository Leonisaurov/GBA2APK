"use strict";
const fs=require("node:fs"),assert=require("node:assert/strict"),ROM=0x08000000,dir=process.argv[2],
    probe=require("../crt-resource-audit").ordinaryCartModeProbe;
for(const [id,size,boot,p,t,obj] of [
    [0,0x400000,0x240,0x4a8,0x8d0,0x02002200],
    [1,0x800000,0x320,0x55a,0xb74,0x03002340],
]){
    const b=Buffer.alloc(size),h=(q,v)=>b.writeUInt16LE(v,q),w=(q,v)=>b.writeUInt32LE(v>>>0,q),
        seq=(q,...a)=>a.forEach((v,i)=>h(q+2*i,v));
    const main=p-8,refs=(p+0xac)&~3;
    const lit=(at,r,ref,value)=>{
        const d=ref-((at+4)&~3);assert.ok((d&3)===0&&d>=0&&d<=1020);
        h(at,0x4800|r<<8|d>>>2);w(ref,value);
    };
    w(0,0xea000000|((boot-8)>>2));b[0xb2]=0x96;
    w(boot,0xe59fc000);w(boot+4,0xe12fff1c);w(boot+8,ROM+main+1);
    lit(main,6,refs,obj);seq(main+2,0x2401,0xe000,0x46c0);
    seq(p,
        0x2380,0x2240,0x2105,0x04db,0x601a,0,0,0x801a,0,0,0x801a,0x801a,0x8019,0x8019,
        0,0x700c,0x801a,0x801a,0x224c,0x801c,0x801c,0x780b,0x54b3,0x2b00,0xd102,
        0,0,0x801a,0xe7fe);
    const literals=[
        [10,3,0x04000052],[12,2,0x051f],[16,3,0x09fffffe],[18,2,0xffffa55a],
        [28,1,ROM+t],[50,3,0x04000204],[52,2,0x4317],
    ];
    for(const [i,[offset,r,value]] of literals.entries())lit(p+offset,r,refs+4+4*i,value);
    b[t+1]=0xac;b[t+2]=0x9a; // arbitrary surrounding non-probe bytes remain unclassified
    const data=probe(b);
    assert.deepEqual(data.plans,[{address:ROM+p,read:ROM+p+42,target:ROM+t,romBytes:size,mode:"ordinary-immutable"}]);
    assert.equal(data.sites.size,1);
    for(const bad of [
        x=>x.writeUInt8(1,t),                                // already-active/nonzero readback
        x=>x.writeUInt8(0x47,t),                             // unrelated nonzero byte
        x=>x.writeUInt16LE(0x7008,p+30),                    // wrong mutation marker
        x=>x.writeUInt16LE(0x801a,p+40),                    // final command no longer mirrors marker
        x=>x.writeUInt16LE(0x780a,p+42),                    // not the proven read destination
        x=>x.writeUInt16LE(0x54bb,p+44),                    // wrong result state store
        x=>x.writeUInt16LE(0xd101,p+48),                    // wrong immutable/active branch geometry
        x=>x.writeUInt32LE(0x09fffffc,refs+12),             // not the mode register
        x=>x.writeUInt32LE(0xa55a,refs+16),                 // unreviewed literal encoding
        x=>x.writeUInt32LE(ROM+t+1,refs+20),                // unaligned data slot
        x=>x.writeUInt32LE(0x0a000000+t,refs+20),           // never expose address mirrors here
        x=>x.writeUInt32LE(ROM+p+28,refs+20),               // points into probe instructions
    ]){
        const x=Buffer.from(b);bad(x);assert.equal(probe(x).sites.size,0);
    }
    assert.equal(probe(b.subarray(0,size-4)).sites.size,0);
    const save=(id,reject)=>{
        fs.writeFileSync(`${dir}/cart-mode-${id}.gba`,b);
        fs.writeFileSync(`${dir}/cart-mode-${id}.expect`,[obj,ROM+p,ROM+t,reject].join(" ")+"\n");
    };
    save(id,0);
    if(id===0){b[t]=1;save("active",1);}
}
console.log("PASS two independently relocated ordinary mode probes; 26 rejecting near misses");
