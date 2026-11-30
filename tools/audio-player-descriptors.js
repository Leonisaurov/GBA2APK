"use strict";
const fs=require("fs"),path=require("path");
const BASE=0x08000000,HEADER=0xc0,MAX_PLANS=32;
const overlaps=(a,n,b,m)=>a<b+m&&b<a+n;
const span=(src,n,region,bytes)=>src>=region&&src+n<=region+bytes;
const inRam=(src,n)=>span(src,n,0x02000000,0x40000)||span(src,n,0x03000000,0x8000);

function inspect(rom,read){
    const pos=read-0x0e;
    const mapped=(p,n)=>Number.isInteger(p)&&p>=HEADER&&p+n<=rom.length;
    if(!mapped(pos,42)||(pos&1))return null;
    const h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p);
    const shaped=(p,ops)=>mapped(p,2*ops.length)&&ops.every((op,i)=>{
        const mask=(op&0xf800)===0x4800?0xff00:op===0xf000||op===0xf800?0xf800:0xffff;
        return (h(p+2*i)&mask)===op;
    });
    const shape=[0x4800,0x0400,0x0c00,0x2800,0xd00f,0x4e00,0x1c05,0x6834,0x6871,0x7a32,0x1c20,
        0xf000,0xf800,0x8970,0x72e0,0x4800,0x61a0,0x360c,0x3d01,0x2d00,0xd1f1];
    if(!shaped(pos,shape))return null;
    const call=pos+0x16;
    const open=call+4+((h(call)<<21)>>9)+2*(h(call+2)&2047);
    const init=[0xb5f0,0x1c07,0x1c0e,0x0612,0x0e14,0x2c00,0xd02a,0x2c10,0xd900,0x2410];
    // Independent callee proof identifies a bounded GBA audio-player initializer;
    // its tail writes at most one track header per 80-byte stride.
    if(!shaped(open,init)||!mapped(open,0x6a)||overlaps(open,0x6a,pos,42)||
        !shaped(open+0x64,[0xbcf0,0xbc01,0x4700])||
        !shaped(open+0x34,[0x2c00,0xd007,0x2100,0x7031,0x1e60,0x0600,0x0e04,0x3650,0x2c00,0xd1f8]))return null;
    const refs=[0,0x0a,0x1e].map(delta=>{
        const p=pos+delta;
        return ((p+4)&~3)+(h(p)&255)*4;
    });
    if(refs.some(r=>!mapped(r,4)||overlaps(r,4,pos,42)||overlaps(r,4,open,0x6a)))return null;
    const count=w(refs[0]),base=w(refs[1])-BASE,workspace=w(refs[2]);
    if(count<1||count>32||!mapped(base,12*count)||(base&3)||(workspace&3)||!inRam(workspace,4)||
        overlaps(base,12*count,pos,42)||overlaps(base,12*count,open,0x6a)||
        refs.some(r=>overlaps(base,12*count,r,4)))return null;
    const rows=[],buffers=[];
    for(let i=0;i<count;i++){
        const p=base+12*i,player=w(p),track=w(p+4),tail=w(p+8),number=tail&255,priority=tail>>>16;
        if((player|track)&3||!inRam(player,64)||!inRam(track,number*80)||
            number<1||number>16||(tail&0xff00)||priority>255)return null;
        const newRanges=[[player,64],[track,number*80]];
        if(overlaps(player,64,track,number*80)||newRanges.some(([ptr,len])=>
            overlaps(ptr,len,workspace,4)||buffers.some(([prev,n])=>overlaps(ptr,len,prev,n))))return null;
        buffers.push(...newRanges);
        rows.push({player,track,number,priority});
    }
    return {read:BASE+read,base:BASE+base,workspace,rows};
}
const fields=[
    {name:"player",pc:0,reg:4,field:0,fallback:"rw"},
    {name:"track",pc:2,reg:1,field:4,fallback:"rw"},
    {name:"number",pc:4,reg:2,field:8,fallback:"rb"},
    {name:"priority",pc:12,reg:0,field:10,fallback:"ldrh"}
];
function prepare(rom){
    const sites=new Map(),plans=[];
    if(rom.length<HEADER+42)return {plans,sites};
    const matching=rom.matchHalfwords?rom.matchHalfwords(0xffff,0x6834,HEADER+14,rom.length-27):null;
    function* candidates(){
        if(matching){yield* matching;return;}
        for(let read=HEADER+14;read+28<=rom.length;read+=2)
            if(rom.readUInt16LE(read)===0x6834)yield read;
    }
    for(const read of candidates()){
        const plan=inspect(rom,read);
        if(!plan)continue;
        if(fields.some(f=>sites.has(plan.read+f.pc)))throw Error("Lecturas de reproductor solapadas");
        const id=plans.push(plan)-1;
        for(const f of fields)
            sites.set(plan.read+f.pc,`R[${f.reg}]=NativeAudioPlayerDescriptors.${f.name}${id}(g,R[6],R[5]);`);
        if(plans.length===MAX_PLANS)break;
    }
    return {plans,sites};
}

function emit(dir,plans){
    const lines=["package com.gba2apk.game;","final class NativeAudioPlayerDescriptors {"];
    for(const [id,p] of plans.entries()){
        const n=p.rows.length;
        for(const f of fields){
            lines.push(`    private static final int[] ${f.name.toUpperCase()}${id}={${p.rows.map(r=>r[f.name]).join(",")}};`,
                `    static int ${f.name}${id}(Game g,int cursor,int remaining){`,
                `        int row=${n}-remaining;`,
                `        if(row<0||row>=${n}||cursor!=0x${p.base.toString(16)}+row*12)return g.${f.fallback}(cursor+${f.field});`,
                `        return ${f.name.toUpperCase()}${id}[row];`,"    }");
        }
    }
    lines.push("}");
    fs.writeFileSync(path.join(dir,"NativeAudioPlayerDescriptors.java"),lines.join("\n")+"\n",{flag:"wx"});
}
module.exports={inspect,prepare,emit};
