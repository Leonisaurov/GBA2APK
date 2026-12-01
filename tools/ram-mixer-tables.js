"use strict";
const find=require("./halfword-candidates");
const ROM=0x08000000,HEADER=0xc0;

// A Thumb mixer wrapper consumes a scalar frame stride and passes it to an
// ARM routine already proved to be copied into RAM. Distinguish its table from
// neighboring code using the two independent witnesses: the exact ARM stores
// using r2 as the channel stride, and mirrored size/rate vectors ending at
// the certified bank. Only lower the addressed stride field.
function prepare(rom,banks){
    const sites=new Map(),tables=new Map();
    if(!banks?.length)return {sites,tables};
    const h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p),ok=(p,n)=>p>=HEADER&&p+n<=rom.length,
        eq=(p,a)=>ok(p,2*a.length)&&a.every((v,i)=>h(p+2*i)===v),
        entry=new Map();
    for(const bank of banks)for(const ins of bank.instructions){
        if(ins.thumb)continue;
        const a=bank.source-ROM+ins.offset;
        if(!ok(a,0xb0)||w(a)!==0xe92d4ff0||w(a+4)!==0xe3a07000||w(a+8)!==0xe3a08080||
            w(a+16)!==0xe1a04002||w(a+20)!==0xe8b10268||w(a+0xa8)!==0xe7803004||w(a+0xac)!==0xe480c004)continue;
        if(ins.offset+0xb0<=bank.bytes&&bank.spans.some((q,i)=>!(i&1)&&q<=ins.offset&&bank.spans[i+1]>=ins.offset+0xb0))
            entry.set(bank.dest+ins.offset,bank);
    }
    if(!entry.size)return {sites,tables};
    for(const p of find(rom,0xffff,0x5852,HEADER+8,rom.length-8)){
        if(!eq(p-6,[0x5c69,0x0089])||(h(p-8)&0xff00)!==0x2100||
            (h(p-2)&0xff00)!==0x4a00||(h(p+2)&0xff00)!==0x9900||
            (h(p+4)&0xf800)!==0xf000||(h(p+6)&0xf800)!==0xf800)continue;
        const veneer=p+8+((h(p+4)<<21)>>9)+2*(h(p+6)&2047);
        if((veneer&3)||!eq(veneer,[0x4778,0xe7fd])||!ok(veneer,12)||w(veneer+4)!==0xe51ff004)continue;
        const bank=entry.get(w(veneer+8)),pool=((p+2)&~3)+4*(h(p-2)&255);
        if(!bank||!ok(pool,4)||pool+4>p-8&&pool<p+8)continue;
        const base=w(pool),at=base-ROM,n=(bank.source-base)/24;
        if((at&3)||!Number.isInteger(n)||n<2||n>8||!ok(at-8*n,32*n))continue;
        const v=Array.from({length:n},(_,i)=>w(at+4*i));
        if(v.some((s,i)=>s<4||s>4096||s&3||i&&s<=v[i-1]))continue;
        const rates=[true,false,false,true,true,false,false,true];
        const annex=at-8*n,guard=(a,l)=>a+l<=annex||a>=bank.source-ROM;
        if(!guard(p-8,16)||!guard(pool,4)||!guard(veneer,12)||
            !rates.every((rate,g)=>v.every((size,i)=>w(annex+4*(n*g+i))===size*(rate?512:1))))continue;
        const fallback="g.rw(R[2]+R[1])",select=v.reduceRight((s,x,i)=>`R[1]==${4*i}?${x}:${s}`,fallback);
        sites.set(ROM+p,`R[2]=R[2]==0x${base.toString(16)}?(${select}):${fallback};`);
        tables.set(base,v);
    }
    return {sites,tables};
}

module.exports={prepare};
