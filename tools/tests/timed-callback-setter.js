'use strict';
const assert=require('node:assert/strict');
const {discoverSetterTargets}=require('../thumb-callback-catalog');
const BASE=0x08000000;
function fixture(origin,ram){
    const rom=Buffer.alloc(0x2000), A=origin,B=A+0x100,V=A+0x180,T=A+0x200,
        h=(p,v)=>rom.writeUInt16LE(v,p),w=(p,v)=>rom.writeUInt32LE(v,p),
        seq=(p,...ops)=>ops.forEach((v,i)=>h(p+2*i,v)),
        lit=(p,r,q,v)=>{h(p,0x4800|(r<<8)|((q-((p+4)&~3))/4));w(q,v);},
        bl=(p,q)=>{const d=q-p-4;seq(p,0xf000|((d>>12)&2047),0xf800|((d>>1)&2047));},
        lane=(p,r,q,c,l)=>{lit(p,r,q,c);seq(p+2,0x8800|(r<<3),0x3001,0x8000|(r<<3));
            lit(p+8,1,q+4,l);seq(p+10,0x0400,0x0c00,0x8809,0x4288,0xd301,0x2000,0x8000|(r<<3));},
        arm=(p,r,q,s)=>{lit(p,0,q,s);seq(p+2,0x6801,0x2900,0xd002,0x8800|(r<<3));bl(p+10,V);},
        setter=(p,c,l,s,t,long)=>{
            const pool=p+32; lit(p,1,pool,c);seq(p+2,0x2000,0x8008);lit(p+6,1,pool+4,l);
            if(long)seq(p+8,0x2250,0x00d2,0x1c10);else h(p+8,0x2030);
            const stop=p+(long?14:10);h(stop,0x8008);lit(stop+2,1,pool+8,s);lit(stop+4,0,pool+12,BASE+t+1);
            seq(stop+6,0x6008,0x4770);
        };
    h(A,0xb510);bl(A+2,V+4);
    lane(A+6,2,A+96,ram,ram+2);lane(A+30,4,A+104,ram+4,ram+6);
    arm(A+54,2,A+112,ram+12);arm(A+68,4,A+116,ram+16);
    seq(A+82,0xbc10,0xbc01,0x4700);h(V,0x4708);h(V+4,0x4770);
    setter(B,ram,ram+2,ram+12,T,true);setter(B+48,ram+4,ram+6,ram+16,T+16,false);
    seq(T,0x4770,0);seq(T+16,0x4770,0);
    return {rom,A,B,V,T,ram,h,w,expected:[BASE+T+1,BASE+T+17]};
}
for(const [o,r] of [[0x200,0x03000100],[0x502,0x02002400]]){
    // ARM Thumb PC-relative pools are absolute-word aligned.
    const make=()=>fixture(o&~3,r);
    let f=make();assert.deepEqual([...discoverSetterTargets(f.rom)].sort((a,b)=>a-b),f.expected);
    for(const mutate of [
        f=>f.h(f.A+22,0x4280), // compare wrong limit register
        f=>f.h(f.A+24,0xd300), // wrap skips only one operation
        f=>f.h(f.A+56,0x6841), // adjacent callback slot
        f=>f.h(f.A+60,0xd001), // null guard jumps into BL
        f=>f.h(f.A+62,0x8820), // sibling counter passed instead
        f=>f.h(f.A+76,0x8810), // malformed sibling
        f=>f.h(f.V,0x4710), // different indirect input
        f=>f.w(f.A+116,f.ram+12), // physically overlapping sibling slots
        f=>f.w(f.A+104,f.ram+2), // sibling aliases an owned limit
        f=>f.w(f.A+96,f.ram+0x40000), // noncanonical/mirrored
        f=>f.w(f.B+32,f.ram+4), // correct slot, wrong counter
        f=>f.w(f.B+36,f.ram+6), // correct slot, wrong limit
        f=>f.w(f.B+40,f.ram+16), // sibling slot
        f=>f.h(f.B+12,0x1c08), // value comes from RAM address, not shifted literal
        f=>f.h(f.B+14,0x7008), // wrong width
        f=>f.w(f.B+44,BASE+f.T), // not Thumb
        f=>f.h(f.B+22,0x46c0), // real leaf return missing
    ]){
        f=make();mutate(f);assert(!discoverSetterTargets(f.rom).has(f.expected[0]));
    }
}
console.log('paired timed callback: two relocated producers, 34 negative controls');
