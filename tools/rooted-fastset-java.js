"use strict";

// Java emission for the independently closed FastSet proof. The caller must
// pass the in-process result of that analyzer, not a profile's claims. Recheck
// byte identity and the runtime's exact preconditions before substituting the
// original reads. No instruction decoding or cartridge byte array on JVM.
const fs=require("node:fs"),path=require("node:path"),crypto=require("node:crypto");
const ROM=0x08000000,ROM_SIZE=0x02000000,MAX_COPIES=32,CLASS="RootedFastSetCopy";
const uint=x=>Number.isInteger(x)&&x>=0&&x<=0xffffffff;
const hex=x=>"0x"+x.toString(16);
const isFastSet=(op,thumb)=>thumb?op===0xdf0c:(op>>>28)!==15&&(op&0x0fffffff)===0x0f0c0000;
function prepare(rom,proof){
    if(!Buffer.isBuffer(rom)||rom.length<0xc4||rom.length>ROM_SIZE||
       proof?.status!=="proved"||!Array.isArray(proof.copies)||!proof.copies.length||
       proof.copies.length>MAX_COPIES)return null;
    const bySite=new Map(),used=new Set();
    for(const c of proof.copies){
        if(!c||![c.site,c.source,c.destination,c.words,c.control].every(uint))return null;
        const thumb=!!(c.site&1),at=(c.site&~1)-ROM,offset=c.source-ROM,bytes=c.words*4;
        if(bySite.has(c.site)||at<0xc0||at+(thumb?2:4)>rom.length||(!thumb&&(at&3))||
           !isFastSet(thumb?rom.readUInt16LE(at):rom.readUInt32LE(at),thumb)||
           c.words<8||c.words>64||(c.words&7)||c.control!==c.words||
           offset<0xc0||(offset&3)||offset+bytes>rom.length||
           (c.destination&3)||
           !((c.destination>=0x02000000&&c.destination+bytes<=0x02040000)||
             (c.destination>=0x03000000&&c.destination+bytes<=0x03007ffc))||
           !Array.isArray(c.data)||c.data.length!==c.words)return null;
        const data=[];
        for(let i=0;i<c.words;i++){
            const value=c.data[i];
            if(!uint(value)||value!==rom.readUInt32LE(offset+i*4))return null;
            data.push(value);
        }
        bySite.set(c.site,{...c,thumb,data,index:bySite.size});
    }
    const length=rom.length,hash=crypto.createHash("sha256").update(rom).digest("hex");
    function selected(sites){
        if(sites===undefined)return used;
        if(!(sites instanceof Set))throw TypeError("FastSet placements require a Set");
        return new Set([...used].filter(site=>sites.has(site)));
    }
    return Object.freeze({
        call(site){
            const plan=bySite.get(site);
            if(!plan)return null;
            used.add(site);
            return CLASS+".copy"+plan.index+"(g);";
        },
        placements(sites){return [...selected(sites)].sort((a,b)=>a-b);},
        emit(dir,sites){
            const placed=selected(sites);
            if(!placed.size)return null;
            const lines=["package com.gba2apk.game;","final class "+CLASS+" {"];
            for(const [site,c] of bySite){
                if(!placed.has(site))continue;
                const src=hex(c.source),dst=hex(c.destination),index=c.index;
                lines.push("  static void copy"+index+"(Game g) {",
                    "    if (!Program.NO_CARTRIDGE || Program.ROM_LENGTH != "+length+
                    ' || !"'+hash+'".equals(Program.ROM_SHA256) ||',
                    "        ((g.CPSR & Game.CPSR_T) != 0) != "+c.thumb+" ||",
                    "        g.R[0] != "+src+" || g.R[1] != "+dst+" || g.R[2] != "+hex(c.control)+
                    ') { g.unsupported("CpuFastSet fuera de la prueba"); return; }');
                // The live identity/tuple and our compile-time lane bounds
                // guarantee the existing proved-word path, not its fallback.
                // Reading each word immediately before its store preserves
                // the order of Game.swi and word-observer callbacks.
                for(let i=0;i<c.words;i++){
                    const delta=4*i;
                    lines.push("    g.ww("+hex(c.destination+delta)+", g.readProvedCartWord("+
                        hex(c.source+delta)+", "+hex(c.data[i])+"));");
                }
                lines.push("  }");
            }
            lines.push("}");
            const name=path.join(dir,CLASS+".java");
            fs.writeFileSync(name,lines.join("\n")+"\n");
            return name;
        }
    });
}
module.exports={prepare,isFastSet};
