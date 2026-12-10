"use strict";

// Diagnostic for a bounded Thumb-1 CPU copy producer at an independently
// supplied entry. No proof that the entry is reached, the destination is
// later executed, or other writes cannot invalidate the installed image.
const BASE=0x08000000;
const overlap=(a,n,b,m)=>a<b+m&&b<a+n;
function inspect(rom,entry) {
    const p=entry-BASE-1;
    const fit=(o,n)=>Number.isSafeInteger(o)&&o>=0xc0&&o+n<=rom.length&&o+n<=0x02000000;
    if(!Buffer.isBuffer(rom)||!Number.isSafeInteger(entry)||(p&1)||!fit(p,20))return null;
    const h=o=>rom.readUInt16LE(o);
    const literals=[p,p+2].map(o=>{
        const op=h(o),at=((o+4)&~3)+4*(op&255);
        return (op&0xf800)===0x4800&&fit(at,4)?{at,r:op>>>8&7,raw:rom.readUInt32LE(at)}:null;
    });
    if(literals.some(x=>!x||overlap(x.at,4,p,20)))return null;
    const count=h(p+4),load=h(p+6),store=h(p+8),backend=h(p+16);
    if((count&0xf800)!==0x2000||!(count&255)||backend!==0xd1f9||h(p+18)!==0x4770)return null;
    const remaining=count>>>8&7,sr=load>>>3&7,dr=store>>>3&7,data=load&7;
    if(sr===dr||new Set([remaining,sr,dr,data]).size!==4||(store&7)!==data||
        !literals.some(x=>x.r===sr)||!literals.some(x=>x.r===dr))return null;
    const pair=new Map([[0x6800,[0x6000,4]],[0x7800,[0x7000,1]],[0x8800,[0x8000,2]]]).get(load&0xffc0);
    if(!pair||(store&0xffc0)!==pair[0])return null;
    const width=pair[1], add=r=>0x3000|(r<<8)|width;
    const up=[h(p+10),h(p+12)];
    if(!up.includes(add(sr))||!up.includes(add(dr))||h(p+14)!==(0x3801|(remaining<<8)))return null;
    const bytes=(count&255)*width;
    const source=literals.find(x=>x.r===sr).raw,destination=literals.find(x=>x.r===dr).raw;
    const src=source-BASE;
    const destEnd=destination>=0x02000000&&destination<0x02040000?0x02040000:
        destination>=0x03000000&&destination<0x03007ffc?0x03007ffc:0;
    if(!fit(src,bytes)||destination+bytes>destEnd||(source|destination)&(width-1)||
        overlap(src,bytes,p,20)||literals.some(x=>overlap(src,bytes,x.at,4)))return null;
    return {entry,source,destination,bytes,width,iterations:count&255,
        firstStore:BASE+p+8,exit:BASE+p+18,admission:false};
}
module.exports={inspect};
