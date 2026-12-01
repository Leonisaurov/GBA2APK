"use strict";
const fs=require("fs"),path=require("path"),find=require("./halfword-candidates");
const ROM=0x08000000,HEADER=0xc0,hex=n=>"0x"+(n>>>0).toString(16);
function prepare(rom,sprites){
    const sites=new Map(),pointers=new Map(),frames=new Map(),protectedRanges=[],
        h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p),valid=(p,n)=>p>=HEADER&&p+n<=rom.length;
    const shape=(p,a)=>!(p&1)&&valid(p,2*a.length)&&a.every((v,i)=>h(p+2*i)===v);
    if(!sprites.length||!valid(HEADER,72))return {sites,pointers,frames};
    const tables=new Set();
    for(const p of sprites)for(const t of p.rows.values()){
        tables.add(t.anims);
        protectedRanges.push([t.template-ROM,24],[t.affines-ROM,4],[t.oam-ROM,8]);
    }
    for(const p of sprites)for(const t of p.shadowAnimations??[])tables.add(t);
    const overlaps=(a,n,b,m)=>a<b+m&&b<a+n;
    const blocked=(at,n)=>protectedRanges.some(([p,k])=>overlaps(at,n,p,k));
    function decode(addr,table){
        const src=addr-ROM,end=table-ROM,commands=[];
        if((addr&3)||addr>=table||!valid(src,4))return null;
        for(let p=src;p<end&&commands.length<128&&valid(p,4)&&!blocked(p,4);p+=4){
            const image=h(p),o=h(p+2);
            if(image===65535){
                if(o!==0)return null;
                commands.push({offset:ROM+p,type:3,v:0,flags:0});return commands;
            }
            if(image===65534){
                if(o>=commands.length)return null;
                commands.push({offset:ROM+p,type:2,v:o,flags:0});return commands;
            }
            if(image===65533){
                if(o<1||o>255)return null;
                commands.push({offset:ROM+p,type:1,v:o,flags:0});
            }else{
                if(image>1023||o>255)return null;
                commands.push({offset:ROM+p,type:0,v:image,flags:o});
            }
        }
        return null;
    }
    for(const t of tables){
        const base=t-ROM;
        for(let i=0;i<32;i++){
            const at=base+4*i;
            if(!valid(at,4)||blocked(at,4)||at!==base&&tables.has(ROM+at))break;
            const source=w(at),sequence=decode(source,t);
            if(!sequence)break;
            pointers.set(ROM+at,source);
            for(const r of sequence)frames.set(r.offset,r);
            if(pointers.size>1024||frames.size>8000)return {sites:new Map(),pointers:new Map(),frames:new Map()};
        }
    }
    if(!pointers.size)return {sites,pointers,frames};
    function add(at,expr){sites.set(ROM+at,expr);}
    const ptr=r=>`R[${r}]=NativeSpriteAnimations.pointer(g,R[${r}]);`;
    const read=(dst,src,n)=>`R[${dst}]=NativeSpriteAnimations.word(g,R[${src}],${n});`;
    for(const p of find(rom,0xffff,0x6809,HEADER+34,rom.length-62)){
        const fast=p-34;
        if(shape(fast,[0xb500,0x1c03,0x303f,0x7801,0x2040,0x4008,0x2800,0xd01d,0x1c18,0x302a,0x7801,0x6898,
            0x0089,0x1809,0x1c18,0x302b,0x7800,0x6809,0x0080,0x1840,0x8802,0x2100,0x5e40,0x2800])){
            add(p,"R[1]=NativeSpriteAnimations.pointer(g,R[1]);");
            add(p+6,"R[2]=NativeSpriteAnimations.word(g,R[0],2);");
            add(p+10,"R[0]=(R[0]&1)==0?(short)NativeSpriteAnimations.word(g,R[0],2):g.ldrsh(R[0]);");
        }
        if(shape(p-18,[0x1c04,0x302a,0x7801,0x68a0,0x0089,0x1809,0x1c20,0x302b,0x7800,0x6809,0x0080,
            0x1840,0x8807,0x46b8,0x6800])){
            add(p,"R[1]=NativeSpriteAnimations.pointer(g,R[1]);");
            add(p+6,"R[7]=NativeSpriteAnimations.word(g,R[0],2);");
            add(p+10,"R[0]=NativeSpriteAnimations.word(g,R[0],4);");
        }
    }
    // An animation can be started/restarted, advanced, drawn, or queried
    // for the command following a repeated frame; each form rebuilds the
    // same two-level table address from the sprite's group and frame bytes.
    for(const p of find(rom,0xffff,0x6809,HEADER+16,rom.length-20)){
        if(shape(p-14,[0x1c22,0x322a,0x7811,0x68a0,0x0089,0x1809,0x7818,0x6809,0x0080,0x1840,
            0x8800,0x4681,0x0400,0x4680,0x1401])){
            add(p,ptr(1));add(p+6,read(0,0,2));
        }
        if(shape(p-18,[0x7829,0x3804,0x4008,0x7028,0x7811,0x68a0,0x0089,0x1809,0x7818,0x6809,0x0080,
            0x1840,0x6800,0x0281,0x0e8b,0x0241,0x0fcf])){
            add(p,ptr(1));add(p+6,read(0,0,4));
        }
        if(shape(p-18,[0x1c20,0x302a,0x7801,0x68a0,0x0089,0x1809,0x1c20,0x302b,0x7800,0x6809,
            0x0080,0x1840,0x6800,0x0241,0x0fcb,0x0200,0x0fc2])){
            add(p,ptr(1));add(p+6,read(0,0,4));
        }
        if(shape(p-18,[0x1c23,0x332a,0x7819,0x68a0,0x0089,0x1809,0x1c22,0x322b,0x7810,0x6809,
            0x0080,0x1840,0x6800,0x0280,0x0e80,0x7010,0x7818,0x68a1,0x0080])){
            add(p,ptr(1));add(p+6,read(0,0,4));
        }
    }
    for(const p of find(rom,0xffff,0x6800,HEADER+14,rom.length-20)){
        if(shape(p-14,[0x1c20,0x302a,0x7800,0x68a1,0x0080,0x1840,0x7811,0x6800,0x0089,0x1809,
            0x2203,0x2300,0x5ec8,0x2800])){
            add(p,ptr(0));add(p+10,"R[0]=(R[1]&1)==0?(short)NativeSpriteAnimations.word(g,R[1],2):g.ldrsh(R[1]);");
        }
        if(shape(p-10,[0x7818,0x68a1,0x0080,0x1840,0x7811,0x6800,0x0089,0x1809,0x880f,0x46b8])){
            add(p,ptr(0));add(p+6,read(7,1,2));
            if(shape(p+10,[0x6808,0x0281,0x0e8b]))add(p+10,read(0,1,4));
        }
    }
    return {sites,pointers,frames};
}
function emit(dir,p){
    const lines=["package com.gba2apk.game;","final class NativeSpriteAnimations {"];
    function make(name,entries,type,emit){
        const ordered=[...entries].sort((a,b)=>a[0]-b[0]),groups=[];
        for(let i=0;i<ordered.length;i+=48)groups.push(ordered.slice(i,i+48));
        const signature=type?"Game g,int p,int width":"Game g,int p",args=type?"g,p,width":"g,p",
            fallback=type?"width==2?g.ldrh(p):g.rw(p)":"g.rw(p)";
        lines.push(`    static int ${name}(${signature}){`);
        for(const [i,rows] of groups.entries())lines.push(
            `        if(p>=${hex(rows[0][0])}&&p<=${hex(rows[rows.length-1][0])})return ${name}${i}(${args});`);
        lines.push(`        return ${fallback};`,"    }");
        for(const [i,rows] of groups.entries()){
            lines.push(`    private static int ${name}${i}(${signature}){switch(p){`);
            for(const [a,v] of rows)lines.push(`        case ${hex(a)}:return ${emit(v)};`);
            lines.push(`        } return ${fallback};}`);
        }
    }
    make("pointer",p.pointers,false,v=>hex(v));
    make("word",p.frames,true,r=>{
        if(r.type===0)return `${r.v}|(width==4?${r.flags}<<16:0)`;
        const op=[0,65533,65534,65535][r.type];
        return `${op}|(width==4?${r.v}<<16:0)`;
    });
    lines.push("}");
    fs.writeFileSync(path.join(dir,"NativeSpriteAnimations.java"),lines.join("\n")+"\n",{flag:"wx"});
}
module.exports={prepare,emit};
