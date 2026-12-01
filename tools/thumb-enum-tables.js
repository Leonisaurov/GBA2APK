"use strict";
const find=require("./halfword-candidates");
const ROM=0x08000000,HEADER=0xc0;

function prepare(rom){
    const h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p),ok=(p,n)=>p>=HEADER&&p+n<=rom.length;
    const candidates=new Map(),sites=new Map(),tables=new Map();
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
        if(candidates.size>128)return {sites:new Map(),tables:new Map()};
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
    return {sites,tables};
}

module.exports={prepare};
