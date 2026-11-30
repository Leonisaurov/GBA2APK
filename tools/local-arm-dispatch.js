"use strict";
const fs=require("node:fs"),path=require("node:path");
const ROM=0x08000000,MIN=0xc0,HEX=n=>"0x"+(n>>>0).toString(16),
    LOAD=0xe5900000,MASK=0xfff00fff;
function imm(op){
    const shift=2*((op>>>8)&15),b=op&255;
    return (b>>>shift)|(b<<(32-shift));
}
function baseAt(read,p,rd){
    let value=0;
    for(let n=0;n<4&&p>=MIN;n++,p-=4){
        const op=read(p),form=(op&0xfffff000)>>>0;
        if(form===(0xe3a00000|(rd<<12))>>>0)return ((value|imm(op))>>>0)-ROM;
        if(form!==(0xe3800000|(rd<<16)|(rd<<12))>>>0)return -1;
        value|=imm(op);
    }
    return -1;
}
function noWrite(op,rd){
    if((op&0xfffffff0)>>>0===0xe128f000)return (op&15)!==15; // MSR CPSR_f, Rm
    if(op>>>28===15)return false;
    const dest=(op>>>12)&15,src=(op>>>16)&15;
    if(dest===rd||dest>=13||src===15)return false;
    return (op&0x0fff0000)===0x03a00000||(op&0x0ff00000)===0x03800000;
}
function inspect(rom,p){
    const read=s=>rom.readUInt32LE(s),load=read(p);
    const rd=(load>>>12)&15;
    if(p<MIN+8||rd>=13||load!==(LOAD|(rd<<16)|(rd<<12))>>>0)return null;
    const add=read(p-4),index=add&15;
    if(index===rd||index>=13||add!==(0xe0800100|(rd<<16)|(rd<<12)|index)>>>0)return null;
    const base=baseAt(read,p-8,rd);
    if(base<p+8||base+8>rom.length)return null;
    let bx=p+4;
    for(;bx<=p+32&&bx+4<=rom.length;bx+=4){
        const op=read(bx);
        if(op===(0xe12fff10|rd)>>>0)break;
        if(!noWrite(op,rd))return null;
    }
    // Inline table begins immediately after the unconditional transfer and
    // ends at the first case. Refuse unrelated tables or targets in the pool.
    if(bx>p+32||bx+4!==base)return null;
    const first=(read(base)&~1)-ROM,count=(first-base)/4;
    if(!Number.isInteger(count)||count<2||count>64||first+2>rom.length)return null;
    const targets=[];
    for(let offset=base;offset<first;offset+=4){
        const key=read(offset),at=(key&~1)-ROM,size=key&1?2:4;
        if(at<first||at+size>rom.length||at-first>2048||(at&(size-1)))return null;
        targets.push(key);
    }
    return {site:ROM+p,bx:ROM+bx,rd,index,base:ROM+base,targets};
}
exports.find=function(rom){
    const plans=[];
    if(rom.length<MIN+32)return plans;
    const candidates=typeof rom.matchMaskedWords==="function"?
        rom.matchMaskedWords(MASK,LOAD,MIN+8,rom.length-7):[];
    if(typeof rom.matchMaskedWords!=="function")for(let p=MIN+8;p+8<=rom.length;p+=4){
        if((rom.readUInt32LE(p)&MASK)>>>0!==LOAD)continue;
        if(candidates.length>=524288)return [];
        candidates.push(p);
    }
    for(const p of candidates){
        const plan=inspect(rom,p);
        if(!plan)continue;
        if(plans.length>=64)return [];
        plans.push(plan);
    }
    return plans;
};
exports.emit=function(dir,plans){
    const out=["package com.gba2apk.game;","final class NativeLocalArmDispatch {"];
    plans.forEach((p,i)=>{
        out.push(`static void target${i}(Game g){int slot=g.R[${p.index}];`,
            `if(slot<0||slot>=${p.targets.length}||g.R[${p.rd}]!=${HEX(p.base)}+(slot<<2)){`,
            'g.unsupported("selector fuera de la tabla de destinos ARM");return;}',
            'switch(slot){');
        p.targets.forEach((target,n)=>out.push(`case ${n}:g.R[${p.rd}]=${HEX(target)};return;`));
        out.push('default:g.unsupported("destino de salto no traducido");}}');
    });
    out.push("}");
    fs.writeFileSync(path.join(dir,"NativeLocalArmDispatch.java"),out.join("\n")+"\n",{flag:"wx"});
};
