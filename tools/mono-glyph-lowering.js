"use strict";
const fs=require("node:fs"),path=require("node:path");
const BASE=0x08000000,MIN=0xc0,ROWS=8,GLYPHS=96,LOAD=0xe5d34000;
const hex=n=>"0x"+(n>>>0).toString(16);
function imm(op){
    const n=2*((op>>>8)&15),b=op&255;
    return ((b>>>n)|(b<<(32-n)))>>>0;
}
function inspect(rom,p){
    const read=n=>rom.readUInt32LE(n);
    if(p<MIN+20||p+64>rom.length||read(p)!==LOAD||
        read(p-16)!==0xe2422020||read(p-12)!==0xe0833182||
        read(p-8)!==0xe3a06008||read(p-4)!==0xe3a05008)return null;
    // Verify the complete pair/row painter, including exact loop back-edges
    // and the packed VRAM stores. Do not bless arbitrary indexed byte reads.
    const loop=[0xe2833001,0xe3a07000,0xe1b040a4,0x23877c01,0xe1b040a4,
        0x23877001,0xe1c070b0,0xe2400002,0xe2555002,0x1afffff6,
        0xe28000f8,0xe2566001,0x1afffff0,0xe8bd00ff,0xe12fff1e];
    if(!loop.every((w,i)=>read(p+4+i*4)===w))return null;
    let start=-1,ptr=0;
    for(let at=p-20;at>=Math.max(MIN,p-32);at-=4){
        const op=read(at),upper=(op&0xfffff000)>>>0;
        if(upper===0xe3a03000){ptr=(ptr|imm(op))>>>0;start=at;break;}
        if(upper!==0xe3833000)return null;
        ptr|=imm(op);
    }
    const font=ptr-BASE,painter=font+GLYPHS*ROWS;
    if(start<0||font<MIN||(font&3)||painter+4>rom.length||
        start-painter<4||start-painter>32||read(painter)!==0xe92d00ff)return null;
    // This resource family has a printable-ASCII bank directly before the
    // painter. Space is blank; all access is constrained by character/row.
    for(let i=0;i<ROWS;i++)if(rom.readUInt8(font+i)!==0)return null;
    return {site:BASE+p,base:BASE+font,read:(c,r)=>rom.readUInt8(font+c*ROWS+r)};
}
exports.find=function(rom){
    if(rom.length<MIN+84)return [];
    const plans=[],end=rom.length-63;
    const starts=typeof rom.matchWords==="function"?rom.matchWords(LOAD,MIN+20,end):[];
    if(typeof rom.matchWords!=="function"){
        for(let p=MIN+20;p<end;p+=4)if(rom.readUInt32LE(p)===LOAD){
            if(starts.length>=524288)return [];
            starts.push(p);
        }
    }
    for(const p of starts){
        const plan=inspect(rom,p);
        if(!plan)continue;
        if(plans.length===16)return [];
        plans.push(plan);
    }
    return plans;
};
exports.emit=function(dir,plans){
    const out=["package com.gba2apk.game;","final class NativeMonoGlyph {"];
    plans.forEach((p,i)=>{
        out.push(`static void row${i}(Game g){int glyph=g.R[2],row=8-g.R[6];`,
            `if(glyph<0||glyph>=96||row<0||row>=8||g.R[3]!=${hex(p.base)}+glyph*8+row){`,
            'g.unsupported("fila de glifo fuera de la fuente traducida");return;}',
            `g.R[4]=(int)(GLYPHS${i}[glyph]>>>(row*8))&255;}`,
            `private static final long[] GLYPHS${i}={`);
        for(let c=0;c<GLYPHS;c++){
            let x="";
            for(let r=ROWS-1;r>=0;r--)x+=("0"+p.read(c,r).toString(16)).slice(-2);
            out.push("0x"+x+"L,");
        }
        out.push("};");
    });
    out.push("}");
    fs.writeFileSync(path.join(dir,"NativeMonoGlyph.java"),out.join("\n")+"\n",{flag:"wx"});
};
