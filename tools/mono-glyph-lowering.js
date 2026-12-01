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
// A separate 8x8 resource form loads two packed 4-row halves for the
// renderer. Prove the local consumer and that the bounded table is data
// at the cartridge tail, not an arbitrary readable cartridge range.
exports.findPacked=function(rom){
    const p=rom.length-GLYPHS*ROWS-16,font=p+16,w=at=>rom.readUInt32LE(at);
    if(p<MIN+20||(p&3)||w(p)!==0xe893000c)return [];
    const adr=w(p-8),call=w(p+4);
    if(w(p-20)!==0xe92d400e||w(p-16)!==0xe2422020||w(p-12)!==0xe1a02182||
        (adr&0xfffff000)>>>0!==0xe28f3000||w(p-4)!==0xe0833002||
        (call>>>24)!==0xeb||w(p+8)!==0xe2800008||w(p+12)!==0xe8bd800e)return [];
    const consumer=p+12+4*((call<<8)>>8);
    if(p+imm(adr)!==font||consumer<MIN||consumer+4>p-20||
        (w(consumer)&0xffff0000)>>>0!==0xe92d0000||w(font)!==0||w(font+4)!==0)return [];
    return [{site:BASE+p,base:BASE+font,read:(i,half)=>w(font+i*ROWS+4*half)}];
};
exports.emit=function(dir,plans,text=[],packed=[]){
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
    packed.forEach((p,i)=>{
        out.push(`static void packed${i}(Game g){int slot=g.R[2];`,
            `if(slot<0||slot>=${GLYPHS*ROWS}||(slot&7)!=0||g.R[3]!=${hex(p.base)}+slot){`,
            'g.unsupported("glifo empaquetado fuera de la fuente traducida");return;}',
            `g.R[2]=PACKED${i}[slot>>>2];g.R[3]=PACKED${i}[(slot>>>2)+1];}`,
            `private static final int[] PACKED${i}={`);
        for(let c=0;c<GLYPHS;c++)out.push(`${hex(p.read(c,0))},${hex(p.read(c,1))},`);
        out.push("};");
    });
    text.forEach((printer,i)=>{
        out.push(`static void char${i}(Game g){int left=g.R[3],addr=g.R[4];`);
        for(const m of printer.messages)
            out.push(`if(left>0&&left<=${m.line.length}&&addr==${hex(m.start+m.line.length)}-left){g.R[2]=${JSON.stringify(m.line)}.charAt(${m.line.length}-left);return;}`);
        out.push('g.unsupported("texto fuera de los mensajes traducidos");}');
    });
    out.push("}");
    fs.writeFileSync(path.join(dir,"NativeMonoGlyph.java"),out.join("\n")+"\n",{flag:"wx"});
};

// Counted strings passed directly to a locally proved glyph painter. No
// per-call state is required: both the live cursor and count are checked.
exports.findText=function(rom,fonts){
    if(!fonts.length||rom.length<MIN+48)return [];
    const painter=new Set(fonts.map(f=>f.base-BASE+GLYPHS*ROWS));
    const w=p=>rom.readUInt32LE(p),branch=(p,op)=>p+8+4*((op<<8)>>8);
    const printer=new Map();
    const readers=typeof rom.matchWords==="function"?rom.matchWords(0xe5d42000,MIN+8,rom.length-31):[];
    if(typeof rom.matchWords!=="function")for(let p=MIN+8;p+32<=rom.length;p+=4){
        if(w(p)!==0xe5d42000)continue;
        if(readers.length>=524288)return [];
        readers.push(p);
    }
    for(const p of readers){
        if(w(p-8)!==0xe92d401f||w(p-4)!==0xe1a04002||
           (w(p+4)>>>24)!==0xeb||!painter.has(branch(p+4,w(p+4))))continue;
        const tail=[0xe2844001,0xe2800008,0xe2533001,0x1afffff9,0xe8bd401f,0xe12fff1e];
        if(tail.every((op,i)=>w(p+8+4*i)===op))printer.set(p-8,{site:BASE+p,messages:[]});
        if(printer.size>16)return [];
    }
    if(!printer.size)return [];
    const mask=0xff000000,value=0xeb000000;
    const candidates=typeof rom.matchMaskedWords==="function"?
        rom.matchMaskedWords(mask,value,MIN+8,rom.length-3):[];
    if(typeof rom.matchMaskedWords!=="function")for(let p=MIN+8;p+4<=rom.length;p+=4){
        if((w(p)&mask)>>>0!==value)continue;
        if(candidates.length>=524288)return [];
        candidates.push(p);
    }
    for(const p of candidates){
        const dest=printer.get(branch(p,w(p)));
        if(!dest)continue;
        const lengthOp=w(p-4);
        if((lengthOp&0xfffff000)>>>0!==0xe3a03000)continue;
        const length=imm(lengthOp);
        if(!length||length>96)continue;
        let value=0,start=-1;
        for(let q=p-8;q>=Math.max(MIN,p-20);q-=4){
            const op=w(q),form=(op&0xfffff000)>>>0;
            if(form===0xe3a02000){start=((value|imm(op))>>>0)-BASE;break;}
            if(form!==0xe3822000)break;
            value|=imm(op);
        }
        if(start<MIN||start+length>rom.length||start<p+4&&start+length>p-20)continue;
        let line="";
        for(let n=0;n<length;n++){
            const c=rom.readUInt8(start+n);
            if(c<32||c>126){line="";break;}
            line+=String.fromCharCode(c);
        }
        if(!line||dest.messages.some(m=>m.start===BASE+start&&m.line===line))continue;
        if(dest.messages.length>=64)return [];
        dest.messages.push({start:BASE+start,line});
    }
    return Array.from(printer.values()).filter(p=>p.messages.length);
};
