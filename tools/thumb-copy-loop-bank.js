"use strict";
const fs=require("fs"),path=require("path");
const BASE=0x08000000,HEADER=0xc0,IWRAM=0x03000000,END=0x03007ffc;
const overlap=(a,n,b,m)=>a<b+m&&b<a+n;
const hex=n=>"0x"+n.toString(16);

function inspect(rom,start,root,capacity){
    const h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p);
    const bounds=(p,n)=>Number.isInteger(p)&&p>=HEADER&&p+n<=rom.length;
    function shape(p,ops,masked=[]){
        return !(p&1)&&bounds(p,2*ops.length)&&ops.every((op,i)=>h(p+2*i)===(masked.includes(i)?
            op|(h(p+2*i)&255):op));
    }
    const literal=pos=>{
        const at=((pos+4)&~3)+(h(pos)&255)*4;
        return bounds(at,4)?{at,value:w(at)}:null;
    };
    const at=start+0xd4,refs=start+0x48;
    if(!shape(refs,[0x4800,0x6004,0x4900,0x1c20,0x3000,0x6008,0x4900,0x3000,0x6008],[0,2,4,6,7])||
        !shape(at,[0x4900,0x2502,0x426d,0x400d,0x4a00,0x6810,0x1c04,0x3400,0x4800,0x1a40,0x03c0,0x0c03,
            0x1e58,0x0400,0x0c03,0x4800,0x4283,0xd009,0x1c06,0x8828,0x8020,0x3502,0x3402,0x1e58,
            0x0400,0x0c03,0x42b3,0xd1f6,0x6811,0x1c08,0x3009,0x6048,0x2000,0xbcf0,0xbc02,0x4708],
            [0,4,7,8,15]))return null;
    const literals=[refs,refs+4,refs+12,at,at+8,at+16,at+30].map(literal);
    if(literals.some(x=>!x||overlap(x.at,4,refs,18)||overlap(x.at,4,at,72)))return null;
    const [rootSlot,tempSlot,targetSlot,from,usedSlot,to,sentinel]=literals.map(x=>x.value);
    if([rootSlot,tempSlot,targetSlot].some(x=>(x&3)||x<IWRAM||x>=END)||
        new Set([rootSlot,tempSlot,targetSlot]).size!==3||targetSlot!==usedSlot||sentinel!==65535)return null;
    const bias=(h(refs+8)&255)+(h(refs+14)&255)+(h(at+14)&255),dest=root+bias,src=(from&~1)-BASE,bytes=to-from;
    if(!(from&1)||!(to&1)||bytes!==48||!bounds(src,bytes)||(src&3)||!Number.isInteger(root)||
        root<IWRAM||(dest&3)||dest+bytes>END||capacity<bias+bytes||
        overlap(src,bytes,refs,18)||overlap(src,bytes,at,72)||literals.some(x=>overlap(src,bytes,x.at,4)))return null;
    // A Thumb byte-copy closure with declared callers' pointer cells, exact
    // loop and terminal stack restoration. The last halfword is alignment.
    const body=[0xb570,0x1c05,0x1c0e,0x682b,0x6831,0x3a01,0x2001,0x4240,0x4282,0xd007,0x1c04,
        0x7818,0x7008,0x3301,0x3101,0x3a01,0x42a2,0xd1f8,0x602b,0x6031,0xbc70,0xbc01,0x4700,0x0000];
    if(!shape(src,body))return null;
    const instructions=body.slice(0,-1).map((_,i)=>({offset:i*2,thumb:true,width:2}));
    if([rootSlot,tempSlot,targetSlot].some(x=>overlap(x,4,dest,bytes)))return null;
    return {source:BASE+src,dest,bytes,instructions,site:BASE+at+38,continuation:BASE+at+56,
        thumbSource:from,anchor:targetSlot,bias:h(at+14)&255};
}

function prepare(rom,arm){
    const plans=[],sites=new Map(),seen=new Set();
    for(const bank of arm.plans)for(const {start,root,capacity} of bank.origins){
        const p=inspect(rom,start,root,capacity);
        if(!p)continue;
        const key=p.site+":"+p.dest;
        if(seen.has(key))continue;
        if(arm.plans.some(a=>overlap(a.dest,a.bytes,p.dest,p.bytes))||
            plans.some(a=>overlap(a.dest,a.bytes,p.dest,p.bytes))||plans.length>=8)return {plans:[],sites:new Map()};
        seen.add(key);
        const id=plans.push(p)-1;
        if(!sites.has(p.site))sites.set(p.site,[]);
        sites.get(p.site).push(id);
    }
    return {plans,sites};
}

function emit(dir,plans){
    const lines=["package com.gba2apk.game;","final class NativeThumbCopyLoopBank {",
        "    private static final int[] CODE={0,46}, EMPTY={};"];
    for(const [i,p] of plans.entries()){
        lines.push(`    static boolean copy${i}(Game g){`,
            "        int[] r=g.R;",
            `        if(r[0]!=65535||r[1]!=${hex(p.thumbSource)}||r[2]!=${hex(p.anchor)}||r[3]!=23||`,
            `           r[4]!=${hex(p.dest)}||r[5]!=${hex(p.source)}||r[6]!=65535||`,
            `           g.rw(r[2])!=${hex(p.dest-p.bias)})return false;`,
            `        g.installTypedIwramBank(${hex(p.dest)},48,CODE,EMPTY,EMPTY);`,
            "        r[4]+=48; r[5]+=48; r[0]=0xffff0000; r[3]=65535;",
            "        g.alu(10,3,0,r[6],true,false,false);",
            `        r[15]=${hex(p.continuation)};`,
            "        return true;",
            "    }");
    }
    lines.push("}");
    fs.writeFileSync(path.join(dir,"NativeThumbCopyLoopBank.java"),lines.join("\n")+"\n",{flag:"wx"});
}
module.exports={inspect,prepare,emit};
