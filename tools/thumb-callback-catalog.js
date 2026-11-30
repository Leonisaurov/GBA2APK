"use strict";
const fs=require("fs"),path=require("path"),{translateThumb}=require("./arm.js");
const BASE=0x08000000,HEADER=0xc0,MAX_PLANS=64;
const overlaps=(a,n,b,m)=>a<b+m&&b<a+n;
const hex=n=>"0x"+n.toString(16);

function inspect(rom,load){
    // Thumb callback loader: save LR in IP, load count and source, then
    // read/validate/store one word per iteration. Preserve both the BL and the
    // stores; only lower the typed ROM read at this site.
    if(!Number.isInteger(load)||(load&1)||load<HEADER+6||load+16>rom.length)return null;
    const h=p=>rom.readUInt16LE(p), w=p=>rom.readUInt32LE(p);
    const count=h(load-4)&255, src=h(load-2);
    if(h(load-6)!==0x46f4||(h(load-4)&0xff00)!==0x2100||(src&0xff00)!==0x4a00||count<2||count>64||
        h(load)!==0x6813||(h(load+2)&0xf800)!==0xf000||(h(load+4)&0xf800)!==0xf800||
        h(load+6)!==0xc008||h(load+8)!==0x3204||h(load+10)!==0x3901||
        h(load+12)!==0xdcf8||h(load+14)!==0x4760)return null;
    const validate=load+6+((h(load+2)<<21)>>9)+2*(h(load+4)&2047);
    if(validate<HEADER||validate+22>rom.length||overlaps(validate,22,load-6,22))return null;
    // Pure sanitizer with fixed branches: preserves R0–R2 and IP, either leaves
    // R3 alone or zeros it depending on the address. Prove its actual code and
    // both literal sources, not just a compiler signature or arbitrary callee.
    const fixed=[[0,0xb401],[2,0x0e50],[4,0xd105],[8,0x4282],[10,0xd301],
        [12,0x0b90],[14,0xd000],[16,0x2300],[18,0xbc01],[20,0x4770]];
    const validatorLiteral=h(validate+6);
    if((validatorLiteral&0xff00)!==0x4800||fixed.some(([d,op])=>h(validate+d)!==op))return null;
    const refA=((load+2)&~3)+4*(src&255),refB=((validate+10)&~3)+4*(validatorLiteral&255);
    const code=[[load-6,22],[validate,22]];
    const disjoint=(p,n)=>code.every(([a,l])=>!overlaps(p,n,a,l));
    if(![refA,refB].every(r=>r>=HEADER&&r+4<=rom.length&&disjoint(r,4)))return null;
    const base=w(refA)-BASE;
    if(base<HEADER||(base&3)||base+4*count>rom.length||w(refB)!==BASE+base||
        !disjoint(base,4*count)||[refA,refB].some(r=>overlaps(r,4,base,4*count)))return null;
    const targets=[];
    for(let i=0;i<count;i++){
        const ptr=w(base+4*i),off=(ptr&~1)-BASE;
        if(!(ptr&1)||off<HEADER||off+6>rom.length||!disjoint(off,6)||
            overlaps(off,6,base,4*count)||[refA,refB].some(r=>overlaps(r,4,off,6)))return null;
        const first=h(off);
        // Entries must look like code starts, and not middle halves of BL,
        // data, table fields, or arbitrary unmapped offsets.
        const move=(first&0xff00)===0x4600&&((first&7)|((first>>>4)&8))!==15&&((first>>>3)&15)!==15;
        if(first!==0x4770&&!move&&(first&0xfe00)!==0xb400&&
            (first&0xf000)!==0x6000&&(first&0xf800)!==0x7800&&(first&0xf800)!==0x2000)return null;
        if(translateThumb(first,BASE+off,h(off+2))===null)return null;
        targets.push(ptr);
    }
    return {load:BASE+load,base:BASE+base,targets};
}

function emit(dir,plans){
    const lines=["package com.gba2apk.game;","final class NativeThumbCallbacks {"];
    for(const [i,p] of plans.entries()){
        lines.push(`    private static final int[] C${i}={${p.targets.map(hex).join(",")}};`,
            `    static int read${i}(Game g,int source,int remaining){`,
            `        int row=C${i}.length-remaining;`,
            `        if(row<0||row>=C${i}.length||source!=${hex(p.base)}+4*row)return g.rw(source);`,
            `        return C${i}[row];`, "    }");
    }
    lines.push("}");
    fs.writeFileSync(path.join(dir,"NativeThumbCallbacks.java"),lines.join("\n")+"\n",{flag:"wx"});
}
module.exports={inspect,emit,MAX_PLANS};
