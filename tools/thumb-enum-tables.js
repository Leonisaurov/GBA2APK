"use strict";
const fs=require("node:fs"),path=require("node:path"),find=require("./halfword-candidates");
const ROM=0x08000000,HEADER=0xc0;

function prepare(rom){
    const h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p),ok=(p,n)=>p>=HEADER&&p+n<=rom.length;
    const candidates=new Map(),sites=new Map(),tables=new Map(),memberships=new Map();
    for(const p of find(rom,0xfe00,0x5800,HEADER+8,rom.length-8)){
        const load=h(p),dst=load&7,base=load>>>3&7,index=load>>>6&7,
            literal=h(p-2),right=h(p-4),left=h(p-6),add=h(p-8);
        if(base===index||(literal&0xff00)!==(0x4800|(base<<8))||
            (right&0xf83f)!==(0x0800|(index<<3)|index)||(left&0xf83f)!==((index<<3)|index)||
            (add&0xfe07)!==(0x1c00|index))continue;
        const bits=32-(left>>>6&31),count=1<<bits;
        if(bits<1||bits>4||(right>>>6&31)!==30-bits)continue;
        const op=h(p+2),lhs=op&7,rhs=op>>>3&7;
        const compare=(op&0xffc0)===0x4280&&lhs!==rhs&&(lhs===dst||rhs===dst)
            &&(h(p+4)&0xf000)===0xd000&&(h(p+4)&0x0f00)<0x0e00;
        const store=(op&0xf800)===0x6000&&lhs===dst&&rhs!==dst&&(op>>>6&31)>0;
        if(!compare&&!store)continue;
        const pool=((p+2)&~3)+4*(literal&255);
        if(!ok(pool,4)||pool+4>p-8&&pool<p+6)continue;
        const source=w(pool),at=source-ROM,end=at+4*count;
        if((at&3)||!ok(at,4*count)||(end>p-8&&at<p+6)||(end>pool&&at<pool+4))continue;
        const group=candidates.get(source)||{count,reads:[],conflict:false};
        group.conflict||=group.count!==count;
        group.reads.push({p,dst,base,index,compare,store});
        candidates.set(source,group);
        if(candidates.size>128)return {sites:new Map(),tables:new Map(),memberships:new Map()};
    }
    for(const [source,{count,reads,conflict}] of candidates){
        if(conflict||!reads.some(r=>r.compare)||!reads.some(r=>r.store)||reads.length>16)continue;
        const values=Array.from({length:count},(_,i)=>w(source-ROM+4*i));
        if(values.some(x=>x>=count)||new Set(values).size<2)continue;
        const hex="0x"+source.toString(16);
        tables.set(source,values);
        for(const {p,dst,base,index} of reads){
            const b=`R[${base}]`,i=`R[${index}]`,addr=`(${b}+${i})`;
            const direct=values.reduceRight((s,v,j)=>`${i}==${4*j}?${v}:${s}`,`g.rw(${addr})`);
            sites.set(ROM+p,`R[${dst}]=${b}==${hex}?( ${direct} ):g.rw(${addr});`);
        }
    }
    // The two signed input bytes form a composite ID, compared against a
    // halfword list. Both the first test and loop termination must depend
    // on the same explicitly loaded sentinel; preserve every original step.
    const eq=(p,a)=>ok(p,2*a.length)&&a.every((v,i)=>h(p+2*i)===v);
    const source=p=>{
        const q=((p+4)&~3)+4*(h(p)&255);
        return ok(q,4)?w(q):null;
    };
    for(const p of find(rom,0xffff,0x8810,HEADER+24,rom.length-54)){
        const f=p-24;
        if(!eq(f,[0xb510])||(h(f+2)&0xff00)!==0x4800||
            !eq(f+4,[0x2100,0x5641,0x0209,0x7840,0x0600,0x1600,0x1840,0x0400,0x0c03])||
            (h(p-2)&0xff00)!==0x4a00||(h(p+2)&0xff00)!==0x4900||
            !eq(p+4,[0x4288,0xd012,0x1c0c,0x1c11,0x8810,0x4298,0xd108,0x2001,0xe00c])||
            !eq(f+60,[0x3102,0x3202,0x8808,0x42a0,0xd1ee,0x2000,0xbc10,0xbc02,0x4708]))continue;
        const slot=source(f+2),base=source(p-2),at=base-ROM;
        if(!(slot>=0x02000000&&slot+2<=0x02040000||slot>=0x03000000&&slot+2<=0x03008000)||
            (at&1)||!ok(at,6)||source(p+2)!==65535||memberships.size>=32)continue;
        const values=[];
        let complete=false;
        for(let j=0;j<=64&&ok(at+2*j,2);j++){
            const v=h(at+2*j);
            if(v===65535){values.push(v);complete=j>=2;break;}
            if(j===64||(v&0x8080)||values.includes(v))break;
            values.push(v);
        }
        if(!complete||at<f+78&&at+2*values.length>f)continue;
        memberships.set(base,values);
        for(const [off,reg] of [[24,2],[36,2],[64,1]])
            sites.set(ROM+f+off,`R[0]=NativeThumbEnumTables.member(g,R[${reg}],0x${base.toString(16)});`);
    }
    return {sites,tables,memberships};
}

function emit(dir,memberships){
    const lines=["package com.gba2apk.game;","final class NativeThumbEnumTables {"];
    for(const [base,values] of memberships)lines.push(`private static final int[] M${base}={${values.join(",")}};`);
    lines.push("static int member(Game g,int p,int base){int d=p-base;if(d>=0&&(d&1)==0)switch(base){");
    for(const [base,values] of memberships)lines.push(`case ${base}:if(d<${values.length*2})return M${base}[d>>>1];break;`);
    lines.push("}return g.ldrh(p);}","}");
    fs.writeFileSync(path.join(dir,"NativeThumbEnumTables.java"),lines.join("\n")+"\n",{flag:"wx"});
}
module.exports={prepare,emit};
