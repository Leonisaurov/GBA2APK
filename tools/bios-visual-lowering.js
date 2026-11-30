"use strict";
const fs=require("node:fs"),path=require("node:path");
const ROM=0x08000000,VRAM=0x06000000,END=0x06018000;
const hex=v=>"0x"+(v>>>0).toString(16);

function literal(rom,p,thumb){
    let rd,addr;
    if(thumb){
        const w=rom.readUInt16LE(p);
        if((w&0xf800)!==0x4800)return null;
        rd=w>>>8&7;addr=((p+4)&~3)+4*(w&255);
    }else{
        const w=rom.readUInt32LE(p);
        if((w&0xff7f0000)>>>0!==0xe51f0000)return null;
        rd=w>>>12&15;addr=p+8+((w&0x800000)?1:-1)*(w&4095);
    }
    return rd<=1&&addr>=0xc0&&!(addr&3)&&addr+4<=rom.length?
        {rd,value:rom.readUInt32LE(addr),literal:addr}:null;
}
function decode(rom,p,rle){
    if(p<0xc0||(p&3)||p+4>rom.length)return null;
    const header=rom.readUInt32LE(p);
    if((header&255)!==(rle?0x30:0x10))return null;
    const size=header>>>8,data=[];
    if(size<2||size>0x18000)return null;
    p+=4;
    const get=()=>p<rom.length?rom.readUInt8(p++):-1;
    while(data.length<size){
        const flags=get();
        if(flags<0)return null;
        if(rle){
            const repeated=(flags&128)!==0,n=(flags&127)+(repeated?3:1);
            if(data.length+n>size)return null;
            const v=repeated?get():0;
            if(v<0)return null;
            for(let j=0;j<n;j++){
                const next=repeated?v:get();
                if(next<0)return null;
                data.push(next);
            }
        }else{
            for(let bit=128;bit&&data.length<size;bit>>>=1){
                const hi=get();
                if(hi<0)return null;
                if((flags&bit)===0){data.push(hi);continue;}
                const lo=get(),n=(hi>>>4)+3,back=((hi&15)<<8)+lo+1;
                // If back=1, halfword decompression may depend on a byte
                // still in the BIOS write buffer. Do not assume the old VRAM.
                if(lo<0||back<=1||back>data.length||data.length+n>size)return null;
                for(let j=0;j<n;j++)data.push(data[data.length-back]);
            }
        }
    }
    return {data,end:p,size};
}
exports.inspect=function(rom,p,thumb){
    const width=thumb?2:4;
    if(p<0xc0+2*width||p+width>rom.length)return null;
    const raw=thumb?rom.readUInt16LE(p):rom.readUInt32LE(p);
    const rle=raw===(thumb?0xdf15:0xef150000);
    if(!rle&&raw!==(thumb?0xdf12:0xef120000))return null;
    const a=literal(rom,p-2*width,thumb),b=literal(rom,p-width,thumb);
    if(!a||!b||a.rd===b.rd)return null;
    const source=a.rd===0?a.value:b.value,dest=a.rd===1?a.value:b.value;
    if(dest<VRAM||dest>=END||(dest&1))return null;
    const d=decode(rom,source-ROM,rle);
    if(!d)return null;
    const dataEnd=dest+(d.size&~1),destEnd=dest+(rle?(d.size+3)&~3:d.size);
    const zeroFrom=dest+((d.size+1)&~1),bytes=d.size&~1;
    const crosses=(a,b)=>source-ROM<b&&d.end>a;
    if(destEnd>END||dataEnd>END||crosses(p-2*width,p+width)||
        crosses(a.literal,a.literal+4)||crosses(b.literal,b.literal+4))return null;
    return {source,dest,sourceEnd:ROM+d.end,destEnd,zeroFrom,data:d.data.slice(0,bytes),rle};
};
exports.emit=function(dir,plans){
    const out=["package com.gba2apk.game;","final class NativeBiosVisual {"];
    plans.forEach((p,i)=>{
        out.push(`static void apply${i}(Game g){g.installBiosVisual(${hex(p.source)},${hex(p.dest)},${hex(p.sourceEnd)},${hex(p.destEnd)},${hex(p.zeroFrom)},${p.rle},DATA${i});}`,
            `private static final String[] DATA${i}={`);
        for(let off=0;off<p.data.length;off+=512){
            let packed="";
            for(let j=off;j<Math.min(off+512,p.data.length);j+=2)
                packed+=("000"+(p.data[j]|p.data[j+1]<<8).toString(16)).slice(-4);
            out.push(JSON.stringify(packed)+",");
        }
        out.push("};");
    });
    out.push("}");
    fs.writeFileSync(path.join(dir,"NativeBiosVisual.java"),out.join("\n")+"\n",{flag:"wx"});
};
