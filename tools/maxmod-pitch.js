"use strict";
const fs=require("node:fs"),path=require("node:path");
const ROM=0x08000000,hex=x=>"0x"+x.toString(16);
const LINEAR=Array.from({length:120},(_,n)=>Math.round(2048*Math.pow(2,n/12)));
const AMIGA=[13696,12928,12192,11520,10848,10240,9664,9120,8608,8128,7680,7256];
// This linked Maxmod variant places period, semitone, modulo and octave
// projections together. Verify all entries before substituting four operands.
function prepare(rom,banks){
    const sites=new Map(),h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p),b=p=>rom.readUInt8(p);
    const exact=[
        0xe5d03018,0xe3130004,0xe59f3048,0x0a000002,0xe0833102,0xe5930060,0xe12fff1e,0xe0830002,
        0xe5d00258,0xe92d4010,0xe1a00080,0xe283ed09,0xe19e00b0,0xe59fe020,0xe000009e,0xe0833122,
        0xe5d332c5,0xe3510000,0xe1a00350,null,0xe8bd4010,0xe12fff1e,
    ];
    const used=new Set(),checked=new Map();
    for(const bank of banks){
        const {source,dest,bytes}=bank,s=source-ROM;
        if((source|dest)&3||s<0xc0||!Number.isInteger(bytes)||s+bytes>rom.length||
            dest<0x03000000||dest+bytes>0x03007ffc)continue;
        const arm=new Set((bank.instructions??[]).filter(x=>!x.thumb&&x.width===4).map(x=>x.offset));
        for(const off of arm){
            if(off<0||(off&3)||off+96>bytes||w(s+off)!==exact[0])continue;
            if(!exact.every((word,i)=>{
                const at=off+4*i;
                return arm.has(at)&&(word===null?w(s+at)>>>24===0x1b:w(s+at)===word);
            }))continue;
            const base=w(s+off+88),p=base-ROM;
            if(p<0xc0||(p&3)||p+739>rom.length||
                p+739>s+off&&p+96<s+off+96||w(s+off+92)!==133808)continue;
            if(!checked.has(base))checked.set(base,
                LINEAR.every((v,i)=>w(p+96+4*i)===v)&&AMIGA.every((v,i)=>h(p+576+2*i)===v)&&
                Array.from({length:109},(_,i)=>b(p+600+i)===i%12).every(Boolean)&&
                Array.from({length:30},(_,i)=>b(p+709+i)===Math.floor(i/3)).every(Boolean));
            if(!checked.get(base))continue;
            const bounds=n=>`R[2]>=0&&R[2]<${n}`,baseHex=hex(base);
            const rows=[
                [20,`${bounds(120)}&&R[3]==${baseHex}+4*R[2]`,"R[0]=NativeMaxmodPitch.linear(R[2]);","linear"],
                [32,`${bounds(109)}&&R[3]==${baseHex}&&R[0]==${baseHex}+R[2]`,"R[0]=R[2]%12;",null],
                [48,`${bounds(109)}&&R[3]==${baseHex}&&R[14]==${hex(base+576)}&&R[0]==2*(R[2]%12)`,
                    "R[0]=NativeMaxmodPitch.amiga(R[2]%12);","amiga"],
                [64,`${bounds(120)}&&R[3]==${baseHex}+(R[2]>>>2)`,"R[3]=R[2]/12;",null],
            ];
            for(const [delta,guard,assignment,type] of rows){
                sites.set(`${source}:${dest}:${off+delta}`,{guard,assignment});
                if(type)used.add(type);
            }
            if(sites.size>64)return {sites:new Map()};
        }
    }
    return {sites,used};
}
function emit(dir,plan){
    if(!plan?.sites.size)return;
    const out=["package com.gba2apk.game;","final class NativeMaxmodPitch {"];
    for(const [name,values] of [["linear",LINEAR],["amiga",AMIGA]])if(plan.used.has(name)){
        out.push(`private static final int[] T_${name}={${values.join(",")}};`,
            `static int ${name}(int index){return T_${name}[index];}`);
    }
    fs.writeFileSync(path.join(dir,"NativeMaxmodPitch.java"),out.concat("}").join("\n")+"\n",{flag:"wx"});
}
module.exports={prepare,emit};
