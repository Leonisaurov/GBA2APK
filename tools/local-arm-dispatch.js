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
    if((op&0x0ff0f000)===0x03500000)return true; // CMP immediate
    if(dest===rd||dest>=13)return false;
    if((op&0x0fff0fff)===0x010f0000)return true; // MRS Rd, CPSR
    if(src===15)return false;
    return (op&0x0fff0000)===0x03a00000||(op&0x0ff00000)===0x03800000||
        ((op&0x0fff0ff0)===0x01a00000&&(op&15)!==15);
}
function thumbKeeps(half,reg){
    if((half&0xfc00)===0x4000)return (half&7)!==reg;       // basic ALU
    if((half&0xf800)===0x2000)return ((half>>>8)&7)!==reg; // MOVS immediate
    if(half<0x2000)return (half&7)!==reg;                  // shift or add/sub
    if((half&0xff00)===0x4600)return ((half&7)|((half>>>4)&8))<13&&
        ((half&7)|((half>>>4)&8))!==reg;                   // MOV high/low, not PC/SP
    if((half&0xf000)===0x5000||(half&0xe000)===0x6000||(half&0xf000)===0x8000)
        return (half&7)!==reg;                           // load/store low registers
    if((half&0xff00)===0xb400||(half&0xff00)===0xbc00)
        return reg>=8||(half&(1<<reg))===0;               // stack data, not PC
    return false;
}
function veneerContinuation(rom,read,targets,load,bx,rd,first){
    // ARM selects a bounded Thumb veneer carrying its explicit
    // continuation in another register. Keep BX semantics unchanged.
    const live=targets.filter(t=>t!==null);
    if(live.length<2||live.some(t=>!(t&1)))return null;
    for(let reg=0;reg<13;reg++){
        if(reg===rd)continue;
        let at=-1;
        for(let p=bx-4;p>load;p-=4){
            at=baseAt(read,p,reg);
            if(at>=0||!noWrite(read(p),reg))break;
        }
        if(at<first)continue;
        const normalized=at&~1,width=at&1?2:4;
        if(normalized+width>rom.length||(normalized&(width-1))||normalized-first>2048)continue;
        if(live.every(t=>{
            const start=(t&~1)-ROM;
            for(let p=start;p<start+12&&p+2<=rom.length;p+=2){
                const op=rom.readUInt16LE(p);
                if(op===(0x4700|(reg<<3)))return p>start;
                if(!thumbKeeps(op,reg))return false;
            }
            return false;
        }))return ROM+at;
    }
    return null;
}
function inspect(rom,p){
    const read=s=>rom.readUInt32LE(s),load=read(p);
    const rd=(load>>>12)&15;
    if(p<MIN+8||rd>=13||load!==(LOAD|(rd<<16)|(rd<<12))>>>0)return null;
    const add=read(p-4),index=add&15;
    if(index===rd||index>=13||add!==(0xe0800100|(rd<<16)|(rd<<12)|index)>>>0)return null;
    let base=baseAt(read,p-8,rd),grouped=false;
    if(base<0&&p>=MIN+16){
        const mask=read(p-8),step=read(p-12);
        if((mask&0xfff0ffff)>>>0===(0xe200001f|(index<<12))>>>0&&
            step===(0xe0800000|(rd<<16)|(rd<<12)|index)>>>0){
            base=baseAt(read,p-16,rd);
            grouped=base>=0;
        }
    }
    if(base<p+8||base+8>rom.length)return null;
    let bx=p+4;
    for(;bx<=p+64&&bx+4<=rom.length;bx+=4){
        const op=read(bx);
        if(op===(0xe12fff10|rd)>>>0)break;
        if(!noWrite(op,rd))return null;
    }
    // Inline table begins immediately after the unconditional transfer and
    // ends at the first case. Refuse unrelated tables or targets in the pool.
    if(bx>p+64||bx+4!==base)return null;
    const first=(read(base)&~1)-ROM,count=(first-base)/4;
    if(!Number.isInteger(count)||count<2||count>64||first+2>rom.length)return null;
    const targets=[];
    for(let offset=base;offset<first;offset+=4){
        const key=read(offset),at=(key&~1)-ROM,size=key&1?2:4;
        if(grouped&&key===0xffffffff){targets.push(null);continue;}
        if(at<first||at+size>rom.length||at-first>2048||(at&(size-1)))return null;
        targets.push(key);
    }
    return {site:ROM+p,bx:ROM+bx,rd,index,base:ROM+base,targets,grouped,
        continuation:veneerContinuation(rom,read,targets,p,bx,rd,first)};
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
        out.push(`static void target${i}(Game g){`);
        if(p.grouped)out.push(`int delta=g.R[${p.rd}]-${HEX(p.base)},slot=delta>>>2,part=g.R[${p.index}];`,
            `if((delta&3)!=0||slot>=${p.targets.length}||part<0||part>31||slot<part){`);
        else out.push(`int slot=g.R[${p.index}];`,
            `if(slot<0||slot>=${p.targets.length}||g.R[${p.rd}]!=${HEX(p.base)}+(slot<<2)){`);
        out.push('g.unsupported("selector fuera de la tabla de destinos ARM");return;}','switch(slot){');
        p.targets.forEach((target,n)=>{if(target!==null)out.push(`case ${n}:g.R[${p.rd}]=${HEX(target)};return;`);});
        out.push('default:g.unsupported("destino de salto no traducido");}}');
    });
    out.push("}");
    fs.writeFileSync(path.join(dir,"NativeLocalArmDispatch.java"),out.join("\n")+"\n",{flag:"wx"});
};
