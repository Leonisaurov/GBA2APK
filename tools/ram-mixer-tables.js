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
        entry=new Map(),rateBanks=new Map();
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
        rateBanks.set(ROM+annex+16*n,{bank,n,v,annex});
    }
    // A second wrapper updates a fixed-point accumulator before the
    // full and short mixers. These other columns have already been proved
    // by the mirrored Annex geometry; still bind all four literal bases
    // and both call veneers to that same executable bank.
    const lit=(at,reg)=>{
        if(!ok(at,2)||(h(at)&0xff00)!==(0x4800|(reg<<8)))return null;
        const loc=((at+4)&~3)+4*(h(at)&255);
        return ok(loc,4)?{loc,value:w(loc)}:null;
    };
    function member(call,bank){
        if(!ok(call,4)||(h(call)&0xf800)!==0xf000||(h(call+2)&0xf800)!==0xf800)return null;
        const t=call+4+((h(call)<<21)>>9)+2*(h(call+2)&2047);
        if(!eq(t,[0x4778,0xe7fd])||(t&3)||!ok(t+4,8)||w(t+4)!==0xe51ff004)return null;
        const off=w(t+8)-bank.dest;
        return bank.instructions.some(ins=>ins.offset===off&&!ins.thumb)?{site:t,off}:null;
    }
    if(rateBanks.size)for(const p of find(rom,0xffff,0x5840,HEADER+14,rom.length-90)){
        if(!eq(p-14,[0x000c,0x0005,0x2024,0x5c28,0x0081])||
            !eq(p-2,[0x9102,0x5840,0x6861,0x68a6,0x1980,0x0a00,0x68bb,0x4281,0xd804,0x7e20,0x2800])||
            !eq(p+38,[0x1109,0x9101,0x2b00,0xd007])||
            !eq(p+48,[0x9b02,0x58cb,0x0011,0x9a01])||!eq(p+60,[0xe006])||
            !eq(p+64,[0x9b02,0x58cb,0x0011,0x9a01])||
            !eq(p+76,[0x7828,0x0080])||!eq(p+82,[0x5808,0x1830,0x60a0]))continue;
        const main=lit(p-4,0),known=rateBanks.get(main?.value);
        if(!known)continue;
        const {bank,n,v,annex}=known,full=member(p+56,bank),short=member(p+72,bank),
            refs=[main,lit(p+46,1),lit(p+62,1),lit(p+80,1)];
        if(!full||!short||full.off===short.off||
            refs.some((r,i)=>!r||r.value!==ROM+annex+4*n*[4,6,5,7][i]||
                r.loc<annex+32*n&&r.loc+4>annex)||
            [p-14,full.site,short.site].some((q,i)=>q<annex+32*n&&q+(i===0?104:12)>annex))continue;
        for(const [i,offset,base,index,dst,rate] of [[0,0,0,1,0,true],[1,50,1,3,3,false],
            [2,66,1,3,3,false],[3,82,1,0,0,true]]){
            const read=`g.rw(R[${base}]+R[${index}])`,values=v.map(x=>rate?512*x:x);
            const select=values.reduceRight((s,x,k)=>`R[${index}]==${4*k}?${x}:${s}`,read);
            sites.set(ROM+p+offset,`R[${dst}]=R[${base}]==0x${refs[i].value.toString(16)}?(${select}):${read};`);
            tables.set(refs[i].value,values);
        }
    }
    return {sites,tables};
}

module.exports={prepare};
