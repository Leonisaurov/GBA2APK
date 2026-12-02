"use strict";
const find=require("./halfword-candidates"),ARM_COPY=require("./bounded-scalar-fields").armReferenceCopyBody();
const ROM=0x08000000,SLOTS=30,hex=x=>"0x"+(x>>>0).toString(16);
// Maxmod's signed effect-to-memory-slot map lives on the stack while its
// original effect handler runs. Specialize only transport loads from the
// proved caller. Keep the guest's stores, aliasing, flags and dispatch.
function prepare(rom,banks){
    const h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p),sites=new Map(),installations=new Map();
    const fit=(p,n)=>p>=0xc0&&p<=rom.length-n,overlap=(p,size,a,n)=>p<a+n&&a<p+size;
    if(!banks?.length)return {sites};
    for(const bank of banks){
        const {source,dest,bytes}=bank,s=source-ROM;
        if(!fit(s,bytes)||((source|dest)&3)||dest<0x03000000||dest+bytes>0x03007ffc)continue;
        const arm=new Set((bank.instructions??[]).filter(x=>!x.thumb&&x.width===4).map(x=>x.offset));
        for(const off of arm){
            if(off<0||off+ARM_COPY.length*4>bytes||w(s+off)!==ARM_COPY[0]||
                !ARM_COPY.every((v,i)=>arm.has(off+4*i)&&w(s+off+4*i)===v))continue;
            const outer=dest+off+220;
            if(installations.has(outer))return {sites:new Map()};
            installations.set(outer,{source,dest,off,outer,start:s+off});
            if(installations.size>8)return {sites:new Map()};
        }
    }
    const after=[0x2108,0x9a02,0xab02,0x185b,0x569b,0x1c5a,0xd005,0x18e3,0x2d00,0xd000,
        0xe15a,0x7ddd,0x7165,0x465b,0x1e58,0x281d,0xd900];
    const before=[0x7e32,0x4691,0x401a,0x9203,0x465a,0x3a01,0x9202,0x464a,0x421a,0xd100,0xe167];
    function append(key,c){
        const rows=sites.get(key)??[];
        rows.push(c);sites.set(key,rows);
    }
    for(const p of find(rom,0xffff,0x221e,0xc0+2*before.length,rom.length-10-2*after.length+1)){
        if(!before.every((x,i)=>h(p-2*before.length+2*i)===x)||h(p+2)>>>8!==0x49||h(p+4)!==0xa804||
            !after.every((x,i)=>h(p+10+2*i)===x))continue;
        const call=p+6,hi=h(call),lo=h(call+2);
        if((hi&0xf800)!==0xf000||(lo&0xf800)!==0xf800)continue;
        const veneer=call+4+((hi<<21)>>9)+2*(lo&2047);
        if((veneer&3)||!fit(veneer,12)||w(veneer)!==0xe7fd4778||w(veneer+4)!==0xe51ff004)continue;
        const inst=installations.get(w(veneer+8));
        if(!inst)continue;
        const pool=((p+6)&~3)+4*(h(p+2)&255),end=p+10+2*after.length;
        if(pool<end||!fit(pool,4))continue;
        const base=w(pool),s=base-ROM;
        if((s&3)||!fit(s,SLOTS)||
            overlap(s,SLOTS,p-2*before.length,end-(p-2*before.length))||
            overlap(s,SLOTS,pool,4)||overlap(s,SLOTS,veneer,12)||
            overlap(s,SLOTS,inst.start,4*ARM_COPY.length))continue;
        const fields=Array.from({length:SLOTS},(_,i)=>(rom.readUInt8(s+i)<<24)>>24);
        const live=fields.filter(v=>v>=0);
        if(!fields.includes(-1)||new Set(live).size<2||fields.some(v=>v< -1||v>16))continue;
        const saved=(ROM+p+10)|1,idx=`(R[1]-${hex(base)})`;
        const owner=`Program.NO_CARTRIDGE&&Program.ROM_LENGTH==${rom.length}&&R[14]==${hex(inst.outer+8)}`+
            "&&(R[13]&3)==0&&((R[13]>=0x02000000&&R[13]<=0x0203ffca)||(R[13]>=0x03000000&&R[13]<=0x03007fca))"+
            `&&g.rw(R[13])==R[13]+24&&g.rw(R[13]+4)==${hex(saved)}&&R[0]==R[13]+24+${idx}`;
        const word=(p,len)=>fields.slice(p,p+len).reduce((v,x,i)=>v|((x&255)<<(8*i)),0);
        const values=Array.from({length:7},(_,i)=>`${idx}==${4*i}?${hex(word(4*i,4))}:`).join("");
        append(`${inst.source}:${inst.dest}:${inst.off+108}`,{
            guard:`${owner}&&g.cond(10)&&${idx}>=0&&${idx}<=24&&(${idx}&3)==0&&R[2]==26-${idx}`,
            assignment:`R[3]=(${values}0);R[1]+=4;`,
        });
        append(`${inst.source}:${inst.dest}:${inst.off+128}`,{
            guard:`${owner}&&g.cond(2)&&${idx}==28&&R[2]==0`,
            assignment:`R[3]=${hex(word(28,2))};R[1]+=2;`,
        });
        // Alternate tracker mode joins the same copy after choosing a
        // 26-slot map. An odd source and word-aligned stack use LDRBGE.
        const altLead=[0x3535,0x0628,0x0e00,0xd002,0x0680,0x0e00,0x7320,0x0032,0x0021,0xe716];
        for(let q=Math.max(end+20,p+32);q<=Math.min(p+2048,rom.length-6);q+=2){
            if(h(q)!==0x221a||h(q+2)>>>8!==0x49||(h(q+4)&0xf800)!==0xe000||
                q+8+((h(q+4)<<21)>>20)!==p+4||
                !altLead.every((v,i)=>i===9?(h(q-2)&0xf800)===0xe000:h(q-20+2*i)===v))continue;
            const ap=((q+6)&~3)+4*(h(q+2)&255);
            if(!fit(ap,4)||ap<q+6)continue;
            const alternate=w(ap),ar=alternate-ROM,n=26;
            if(!(ar&1)||!fit(ar,n)||overlap(ar,n,s,SLOTS)||overlap(ar,n,ap,4)||
                overlap(ar,n,q-20,26)||overlap(ar,n,p-2*before.length,end-(p-2*before.length))||
                overlap(ar,n,veneer,12)||overlap(ar,n,inst.start,4*ARM_COPY.length))continue;
            const slots=Array.from({length:n},(_,i)=>rom.readUInt8(ar+i));
            if(!slots.includes(255)||new Set(slots.filter(v=>v!==255)).size<2||slots.some(v=>v!==255&&v>16))continue;
            const off=`(R[1]-${hex(alternate)})`,
                guard=owner.replaceAll(idx,off);
            const digits=slots.map(v=>"\\u"+(v+0x400).toString(16).padStart(4,"0")).join("");
            append(`${inst.source}:${inst.dest}:${inst.off+204}`,{
                guard:`${guard}&&g.cond(10)&&${off}>=0&&${off}<${n}&&R[2]==${n-1}-${off}`,
                assignment:`R[3]="${digits}".charAt(${off})-0x400;R[1]++;`,
            });
        }
        if([...sites.values()].some(a=>a.length>8))return {sites:new Map()};
    }
    return {sites};
}
module.exports={prepare};
