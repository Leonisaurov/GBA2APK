"use strict";
const fs=require("fs"),path=require("path");
const find=require("./halfword-candidates");
const BASE=0x08000000,HEADER=0xc0,IWRAM=0x03000000,VECTOR=0x03007ffc;
const hex=n=>"0x"+n.toString(16);
const overlaps=(a,n,b,m)=>a<b+m&&b<a+n;

function inspect(rom,site){
    const h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p);
    const bounds=(p,size)=>Number.isInteger(p)&&p>=HEADER&&p+size<=rom.length;
    const shape=(p,ops)=>!(p&1)&&bounds(p,2*ops.length)&&ops.every((op,i)=>{
        const mask=(op&0xf800)===0x4800||op===0x3200||op===0x3000?0xff00:op===0xf000||op===0xf800?0xf800:0xffff;
        return (h(p+i*2)&mask)===op;
    });
    const literal=p=>{
        const slot=((p+4)&~3)+(h(p)&255)*4;
        return bounds(slot,4)?{slot,value:w(slot)}:null;
    };
    const p=site-0x1c;
    if(!shape(p,[0xb510,0x1c03,0x0612,0x0e12,0x2a01,0xd117,0x1c1a,0x3200,0x600a,
        0x4900,0x4800,0x6008,0x604a,0x4800,0x6088,0x6888,0x4900,0x4a00,0x1898,0xe00e]))return null;
    const regs=[0x12,0x14,0x1a,0x20,0x22].map(d=>literal(p+d));
    if(regs.some(x=>!x||overlaps(p,40,x.slot,4)))return null;
    const [dma,donor,control,anchor,tail]=regs.map(x=>x.value),bytes=(control&65535)*2,bias=h(p+0x0e)&255;
    if(dma!==0x040000d4||(control>>>16)!==0x8000||bytes<64||bytes>8192||(bytes&3)||
        !bounds(donor-BASE,bytes)||(donor&3)||(anchor&3)||anchor<IWRAM||anchor>=VECTOR||
        (bias&3)||bias===0||(tail&3)||tail!==bias+bytes||
        overlaps(donor-BASE,bytes,p,40)||regs.some(r=>overlaps(donor-BASE,bytes,r.slot,4)))return null;
    // A no-copy branch exposes the original code pointer, never treats the
    // selected storage as a data asset. Both forms must share the same root.
    if(!shape(p+0x3c,[0x4800,0x6008,0x4900,0x1c18,0x3000,0x6008]))return null;
    const fallback=literal(p+0x3c),out=literal(p+0x40);
    if(!fallback||!out||fallback.value!==donor||out.value!==anchor||(h(p+0x44)&255)!==bias)return null;
    return {site:BASE+site,producer:BASE+p,source:donor,control,bytes,bias,anchor};
}

function audit(rom){
    if(rom.length<HEADER+0x4a)return [];
    const results=[];
    for(const site of find(rom,0xffff,0x6088,HEADER+0x1c,rom.length-45)){
        const p=inspect(rom,site);
        if(p)results.push(p);
        if(results.length>=32)break;
    }
    return results;
}
function classify(rom,bank,dest){
    if(!Number.isInteger(dest)||(dest&3)||dest<IWRAM||dest+bank.bytes>VECTOR)return null;
    const proof=require("./cpuset-bank-audit").classify(rom,{...bank,dest,thumbEntry:false},true);
    if(proof.unclassifiedBytes!==0||proof.instructions.some(i=>i.thumb)||
        proof.findings.some(x=>x!=="BX indirecto sin destino probado"))return null;
    const b=bank.source-BASE,w=p=>rom.readUInt32LE(p);
    const veneers=proof.unresolved.map(address=>address-dest);
    if(veneers.some(offset=>{
        const bx=w(b+offset);
        return bx<0xe12fff10||bx>0xe12fff12||!proof.callOnlyArm.includes(offset)||offset<bank.bytes-12;
    }))return null;
    const values=[];
    for(const off of proof.literals){
        const value=w(b+off);
        if(value!==bank.anchor){
            // The sole non-pointer family accepted here is a packed command
            // transported by the bank. Audit all consumers and reject blobs or
            // unknown literals even when they occupy a literal-pool slot.
            const loads=proof.instructions.filter(i=>{
                const op=w(b+i.offset);
                return (op&0x0f7f0000)===0x051f0000&&
                    i.offset+8+((op&0x800000)?1:-1)*(op&4095)===off;
            });
            if(!loads.length||loads.some(i=>i.offset<4||i.offset+8>bank.bytes||
                ((w(b+i.offset)&0xfffff000)>>>0)!==0xe59f3000||
                w(b+i.offset-4)!==0xe5912024||w(b+i.offset+4)!==0xe5823000))return null;
        }
        values.push(value);
    }
    return {dest,instructions:proof.instructions,veneers,literals:proof.literals,values};
}
function destinations(rom,bank,details=false){
    const h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p),calls=new Map(),results=new Map();
    const hit=(p,n)=>p>=HEADER&&p+n<=rom.length;
    const read=p=>{
        const addr=((p+4)&~3)+(h(p)&255)*4;
        return hit(addr,4)?w(addr):null;
    };
    const init=[0x4931,0x2300,0x009b,0x18e0,0x6008,0x2501,0x1c16,0x1c0c,0x00aa,0x1993,
        0x1e69,0x0089,0x1988,0x6800,0x3000,0x6018,0x1912,0x1909,0x6808,0x3000,0x6010,0x1c68,
        0x0400,0x0c05,0x2d00,0xd9ed,0x4800,0x6801,0x3100,0x4c00,0x68e0,0x3000,0x6008,0x4661,0x1c3a];
    for(const p of find(rom,0xf800,0xf000,HEADER,rom.length-3)){
        if((h(p+2)&0xf800)!==0xf800)continue;
        const target=p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047);
        if(!hit(target,2))continue;
        if(!calls.has(target))calls.set(target,[]);
        calls.get(target).push(p);
    }
    for(const call of calls.get(bank.producer-BASE)||[]){
        const start=call-0xaa,q=call-0x46;
        if(!hit(start,0xae)||h(start)!==0xb5f0||h(start+2)!==0x1c04||
            init.some((op,i)=>{
                const masked=[0,1,14,19,24,26,28,29,31].includes(i);
                return (h(q+2*i)&(masked?0xff00:0xffff))!==(op&(masked?0xff00:0xffff));
            }))continue;
        const table=read(q),other=read(q+58),stride=h(q+38)&255,count=h(q+48)&255,offset=(h(q+2)&255)*4;
        if(table===null||other!==table||count!==3||!stride||(h(q+62)&255)!==stride||
            table<IWRAM||table+16>VECTOR||(table&3))continue;
        for(const p of calls.get(start)||[]){
            if(!hit(p-12,16)||h(p-12)!==0xb510||(h(p-10)&0xff00)!==0x4800||
                (h(p-8)&0xff00)!==0x4900||(h(p-6)&0xff00)!==0x4c00||
                h(p-4)!==0x1c22||h(p-2)!==0x2301)continue;
            const root=read(p-10),capacity=read(p-8),rootBias=offset+(count+1)*stride+bank.bias;
            if(root===null||capacity===null||(root&3)||root<IWRAM||capacity<rootBias+bank.bytes||
                root+rootBias+bank.bytes>VECTOR)continue;
            const dest=root+rootBias,link=BASE+call+5;
            if(!results.has(dest))results.set(dest,{links:new Set(),origins:new Map()});
            const result=results.get(dest);
            result.links.add(link);
            result.origins.set(start+":"+root,{start,root,capacity});
        }
    }
    return Array.from(results,([dest,value])=>({dest,links:Array.from(value.links),
        ...(details?{origins:Array.from(value.origins.values())}:{})}));
}
function prepare(rom){
    const plans=[],sites=new Map();
    for(const bank of audit(rom))for(const {dest,links,origins} of destinations(rom,bank,true)){
        const proof=classify(rom,bank,dest);
        if(!proof)continue;
        const spans=[];
        for(const ins of proof.instructions.slice().sort((a,b)=>a.offset-b.offset)){
            if(spans.length&&spans[spans.length-1]===ins.offset)spans[spans.length-1]+=ins.width;
            else spans.push(ins.offset,ins.offset+ins.width);
        }
        if(plans.some(a=>overlaps(a.dest,a.bytes,dest,bank.bytes))||plans.length>=8)
            return {plans:[],sites:new Map()};
        const id=plans.push({...bank,...proof,links,origins,spans})-1;
        if(!sites.has(bank.site))sites.set(bank.site,[]);
        sites.get(bank.site).push(id);
    }
    return {plans,sites};
}
function emit(dir,plans){
    const lines=["package com.gba2apk.game;","final class NativeDmaArmBank {"];
    for(const [i,p] of plans.entries()){
        for(const [name,values] of [["SPANS",p.spans],["LITERALS",p.literals],["VALUE",p.values]])
            lines.push(`    private static final int[] ${name}${i}={${values.map(hex).join(",")}};`);
        lines.push(`    static boolean write${i}(Game g){`,
            `        if(${p.links.map(l=>`g.R[14]!=${hex(l)}`).join("&&")})return false;`,
            `        return g.writeTypedDmaBank(${hex(p.source)},${hex(p.dest)},${hex(p.control)},SPANS${i},LITERALS${i},VALUE${i});`,
            "    }");
    }
    lines.push("}");
    fs.writeFileSync(path.join(dir,"NativeDmaArmBank.java"),lines.join("\n")+"\n",{flag:"wx"});
}
module.exports={inspect,audit,classify,destinations,prepare,emit};
