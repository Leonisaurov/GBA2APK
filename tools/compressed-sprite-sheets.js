"use strict";
const fs=require("fs"),path=require("path"),find=require("./halfword-candidates"),
    {decodeLz77}=require("./bios-visual-lowering");
const ROM=0x08000000,HEADER=0xc0,EWRAM=0x02000000,END=0x02040000,hex=n=>"0x"+(n>>>0).toString(16);
const overlaps=(x,n,y,m)=>x<y+m&&y<x+n;
function prepare(rom){
    const plans=[],reads=new Map(),swis=new Map(),assets=new Map(),loaders=new Map(),
        h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p);
    const good=(p,n)=>p>=HEADER&&p+n<=rom.length;
    if(!good(HEADER,64))return {plans,reads,swis,assets};
    const shape=(p,a)=>!(p&1)&&good(p,2*a.length)&&a.every((n,i)=>{
        const mask=(n&0xf800)===0x4800?0xff00:n===0xf000||n===0xf800?0xf800:0xffff;
        return (h(p+2*i)&mask)===n;
    });
    const bl=p=>p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047);
    const lit=p=>{
        const place=((p+4)&~3)+4*(h(p)&255);
        return good(place,4)?{place,value:w(place)}:null;
    };
    for(const p of find(rom,0xffff,0xb530,HEADER,rom.length-47)){
        if(!shape(p,[0xb530,0xb082,0x1c04]))continue;
        const fixed=shape(p+6,[0x6820,0x4d00,0x1c29,0xf000,0xf800]),
            dynamic=shape(p+6,[0x1c0d,0x6820,0xf000,0xf800]);
        if(!fixed&&!dynamic)continue;
        const after=p+(fixed?16:14),copy=after-4;
        if(!shape(after,[0x9500,0x88e1,0x0409,0x88a0,0x4308,0x9001,0x4668,0xf000,0xf800]))continue;
        const swi=bl(copy);
        if(!shape(swi,[0xdf11,0x4770])||!good(bl(after+14),2))continue;
        const scratch=fixed?lit(p+8):null;
        if(fixed&&(!scratch||scratch.value<EWRAM||scratch.value>END-32||(scratch.value&3)))continue;
        loaders.set(p,{start:p,after,swi,scratch:scratch?scratch.value:0,rows:new Map()});
    }
    if(!loaders.size)return {plans,reads,swis,assets};
    let totalBytes=0;
    for(const p of find(rom,0xf800,0xf000,HEADER+6,rom.length-11)){
        if((h(p+2)&0xf800)!==0xf800)continue;
        const loader=loaders.get(bl(p));
        if(!loader)continue;
        let ref=null,count=0;
        if((h(p-2)&0xff00)===0x4800){ref=lit(p-2);count=1;}
        else if(shape(p-6,[0x2500,0x4c00,0x1c20,0xf000,0xf800,0x3408,0x3501])&&
            (h(p+8)&0xff00)===0x2d00&&h(p+10)===0xd9f8){ref=lit(p-4);count=1+(h(p+8)&255);}
        if(!ref||count>32)continue;
        const base=ref.value-ROM,end=base+count*8;
        if((base&3)||!good(base,count*8)||overlaps(base,count*8,p-6,18)||
            overlaps(base,count*8,ref.place,4)||overlaps(base,count*8,loader.start,46))continue;
        const proposed=[];
        for(let at=base;at<end;at+=8){
            const data=w(at),bytes=h(at+4),tag=h(at+6);
            if(bytes<32||bytes>32768||(bytes&31)||tag===65535||(data&3)||!good(data-ROM,6))break;
            const image=decodeLz77(rom,data);
            if(!image||image.size!==bytes||overlaps(base,count*8,data-ROM,image.end-(data-ROM))||
                overlaps(loader.start,46,data-ROM,image.end-(data-ROM)))break;
            proposed.push({ptr:ROM+at,data,bytes,tag,image});
        }
        if(proposed.length!==count)continue;
        for(const entry of proposed){
            if(!assets.has(entry.data)){
                totalBytes+=entry.bytes;
                if(totalBytes>0x120000||assets.size>=256)return {plans:[],reads:new Map(),swis:new Map(),assets:new Map()};
                assets.set(entry.data,{image:entry.image,index:assets.size});
            }
            loader.rows.set(entry.ptr,entry);
        }
    }
    for(const p of loaders.values())if(p.rows.size){
        const index=plans.push(p)-1,addr=ROM+p.swi;
        for(const [q,r,off] of [[p.start+(p.scratch?6:8),0,0],[p.after+2,1,6],[p.after+6,0,4]])
            reads.set(ROM+q,`R[${r}]=NativeCompressedSpriteSheets.field${index}(g,R[4],${off});`);
        if(!swis.has(addr))swis.set(addr,[]);
        swis.get(addr).push(index);
        if(plans.length>=16)break;
    }
    return {plans,reads,swis,assets};
}
function emit(dir,prepared){
    const lines=["package com.gba2apk.game;","final class NativeCompressedSpriteSheets {"];
    for(const a of prepared.assets.values()){
        lines.push(`    private static final String[] DATA${a.index}=data${a.index}();`,
            `    private static String[] data${a.index}(){return new String[]{`);
        for(let off=0;off<a.image.data.length;off+=512){
            let hexes="";
            for(let i=off;i<Math.min(off+512,a.image.data.length);i++)hexes+=("0"+a.image.data[i].toString(16)).slice(-2);
            lines.push(JSON.stringify(hexes)+",");
        }
        lines.push("    };}");
    }
    for(const [i,p] of prepared.plans.entries()){
        lines.push(`    static int field${i}(Game g,int pointer,int offset){`,"        switch(pointer){");
        for(const r of p.rows.values())lines.push(
            `            case ${hex(r.ptr)}:return offset==0?${hex(r.data)}:offset==4?${r.bytes}:offset==6?${r.tag}:g.ldrh(pointer+offset);`);
        lines.push("        } return offset==0?g.rw(pointer):g.ldrh(pointer+offset);","    }",
            `    static boolean unpack${i}(Game g){`,
            "        int[] r=g.R;int d=r[1];",
            `        if(r[14]!=${hex(ROM+p.after+1)}||d!=r[5]||d<0x02000000||(d&3)!=0${p.scratch?`||d!=${hex(p.scratch)}`:""})return false;`,
            "        switch(r[4]){");
        for(const r of p.rows.values()){
            const a=prepared.assets.get(r.data);
            lines.push(`            case ${hex(r.ptr)}:if(r[0]!=${hex(r.data)}||d>${hex(END-r.bytes)})return false;`,
                `                g.installBiosDecoded(${hex(r.data)},d,0,${hex(ROM+a.image.end)},d+${r.bytes},d+${r.bytes},false,false,true,DATA${a.index});`,
                "                return true;");
        }
        lines.push("        } return false;","    }");
    }
    lines.push("}");
    fs.writeFileSync(path.join(dir,"NativeCompressedSpriteSheets.java"),lines.join("\n")+"\n",{flag:"wx"});
}
module.exports={prepare,emit};
