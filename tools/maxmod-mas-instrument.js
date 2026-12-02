"use strict";
const fs=require("node:fs"),path=require("node:path");
const ROM=0x08000000,hex=x=>"0x"+x.toString(16);
function descriptors(rom,plan){
    const records=new Map(),b=p=>rom.readUInt8(p),h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p);
    for(const [body,{instruments,samples}] of plan.entries){
        const s=body-ROM,firstSample=samples[0]??w(s+276+4*(instruments.length+samples.length));
        for(const [index,off] of instruments.entries()){
            const limit=(instruments[index+1]??firstSample)-off,p=s+off;
            if((p&3)||limit<12||h(p+10)!==0)continue;
            let cursor=12;
            for(let lane=0;lane<3;lane++)if(b(p+5)&(1<<lane)){
                if(cursor+8>limit||b(p+cursor)!==8+4*b(p+cursor+5)){cursor=-1;break;}
                cursor+=b(p+cursor);
            }
            if(cursor<0||cursor>limit)continue;
            const selector=h(p+8),compact=!!(selector&0x8000);
            if(compact){
                const sample=selector&0x7fff;
                if(cursor===limit&&sample<=samples.length)
                    records.set(body+off,{index,kind:"single",sample});
            }else{
                if(selector!==cursor||selector+240!==limit)continue;
                const lanes=Array.from({length:120},(_,note)=>{
                    const pair=h(p+selector+2*note);
                    return {note:pair&255,sample:pair>>>8};
                });
                if(lanes.every(x=>x.note<120&&x.sample<=samples.length))
                    records.set(body+off,{index,kind:"mapped",offset:selector,lanes});
            }
            if(records.size>512)return new Map();
        }
    }
    return records;
}
// The callback comes through a statically checked ARM interworking veneer
// to the instrument (not sample) directory helper. The live return PC and
// still-scaled one-based index identify the exact selected slot on return.
function prepare(rom,directory,banks){
    const sites=new Map();
    if(!directory?.instrumentFunctions?.size)return {sites};
    const records=descriptors(rom,directory),w=p=>rom.readUInt32LE(p);
    if(!records.size)return {sites};
    const shape=[
        0xe1d030d9,0xe3530000,0xe5d52016,0xaa000006,0xe3540000,0x11d030b8,0x15c43015,
        0xe5c52007,0xe5d50007,0xe8bd4070,0xe12fff1e,0xe1d030b8,0xe1a03883,0xe1a038a3,
        0xe0800082,0xe19030b3,0xe3540000,0xe5c53007,0x11a03423,0x15c43015,
    ];
    for(const bank of banks){
        const {source,dest,bytes}=bank,p=source-ROM;
        if((source|dest)&3||p<0xc0||!Number.isInteger(bytes)||p+bytes>rom.length||
            dest<0x03000000||dest+bytes>0x03007ffc)continue;
        const arm=new Set((bank.instructions??[]).filter(x=>!x.thumb&&x.width===4).map(x=>x.offset));
        for(const off of arm){
            if(off<0||off+4+shape.length*4>bytes||(off&3))continue;
            const bl=w(p+off);
            if(bl>>>24!==0xeb||!shape.every((word,i)=>arm.has(off+4+4*i)&&w(p+off+4+4*i)===word))continue;
            const veneer=off+8+(((bl<<8)>>8)*4);
            if(veneer<0||veneer+12>bytes||!arm.has(veneer)||!arm.has(veneer+4)||
                w(p+veneer)!==0xe59fc000||w(p+veneer+4)!==0xe12fff1c)continue;
            const target=w(p+veneer+8);
            if(!(target&1)||!directory.instrumentFunctions.has(target-1))continue;
            const lr=hex(dest+off+4);
            for(const [delta,mode] of [[4,0],[0x18,1],[0x30,2],[0x40,3]]){
                if(mode===3&&!Array.from(records.values()).some(r=>r.kind==="mapped"))continue;
                const call=mode===3?`NativeMaxmodInstrument.notePair(g,R[0],R[1],R[2],R[3],${lr})`:
                    `NativeMaxmodInstrument.selector(g,R[0],R[1],${lr},${mode})`;
                const value=mode===0?`(byte)(${call}>>>8)`:call;
                sites.set(`${source}:${dest}:${off+delta}`,{guard:`${mode===1?"g.cond(1)&&":""}${call}>=0`,assignment:`R[3]=${value};`});
            }
            if(sites.size>32)return {sites:new Map()};
        }
    }
    return {sites,records,owner:directory.owner};
}
function emit(dir,plan){
    if(!plan?.sites.size)return;
    const {records,owner}=plan,out=["package com.gba2apk.game;","final class NativeMaxmodInstrument {"];
    out.push(`private static boolean owner(Game g,int ret){return Program.NO_CARTRIDGE&&g.R[14]==ret&&`+
        `g.rw(${hex(owner.bankSlot)})==${hex(owner.bankAddress)}&&g.rw(${hex(owner.bankCountSlot)})==${owner.moduleCount};}`);
    out.push("static int selector(Game g,int base,int index,int ret,int mode){if(!owner(g,ret))return -1;switch(base){");
    for(const [addr,r] of records)out.push(r.kind==="single"?
        `case ${hex(addr)}:return index==${r.index*4}&&mode!=2?0x8000|${r.sample}:-1;`:
        `case ${hex(addr)}:return index==${r.index*4}&&mode!=1?${r.offset}:-1;`);
    out.push("default:return -1;}}",
        "static int notePair(Game g,int address,int index,int note,int map,int ret){",
        "if(note<0||note>=120||!owner(g,ret))return -1;switch(address-(note<<1)){");
    for(const [addr,r] of records)if(r.kind==="mapped"){
        const lanes=r.lanes.map(({note,sample})=>(note|(sample<<8)).toString(16).padStart(4,"0")).join("");
        out.push(`case ${hex(addr)}:return index==${r.index*4}&&map==${r.offset}?pair("${lanes}",note):-1;`);
    }
    out.push("default:return -1;}}",
        "private static int pair(String s,int note){int p=note<<2;return Character.digit(s.charAt(p),16)<<12|"+
        "Character.digit(s.charAt(p+1),16)<<8|Character.digit(s.charAt(p+2),16)<<4|Character.digit(s.charAt(p+3),16);}}");
    fs.writeFileSync(path.join(dir,"NativeMaxmodInstrument.java"),out.join("\n")+"\n",{flag:"wx"});
}
module.exports={prepare,emit};
