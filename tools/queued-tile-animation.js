"use strict";
const find=require("./halfword-candidates");
const BASE=0x08000000,HEADER=0xc0,hex=a=>"0x"+a.toString(16);
const LOAD=0x4800,BL=0xf000,TAIL=0xf800;
// Bounded queue append. Count is a byte and BHI skips the entire append.
// Keep all three Store widths, literal uses, and exactly one increment.
const PRODUCER=[0xb570,0x1c04,0x1c0d,0x0412,0x0c16,0x4b00,0x7818,0x2813,0xd816,
    0x4a00,0x1c01,0x0048,0x1840,0x0080,0x1880,0x6004,0x7819,0x0048,0x1840,0x0080,
    0x1d11,0x1840,0x6005,0x7819,0x0048,0x1840,0x0080,0x1880,0x8106,0x7818,0x3001,
    0x7018,0xbc70,0xbc01,0x4700];
// Deferred drain independently verifies the source/destination/length record,
// exact DMA3 transfer registers and immediate halfword mode.
const DRAIN=[0xb570,0x2300,0x4c00,0x1c26,0x7820,0x4283,0xda11,0x4a00,0x4900,0x2580,0x062d,
    0x6808,0x6010,0x6848,0x6050,0x8908,0x0840,0x4328,0x6090,0x6890,0x310c,0x3301,
    0x7820,0x4283,0xdbf1,0x2000,0x7030,0xbc70,0xbc01,0x4700];
const READER=[0xb500,0x0400,0x4a00,0x21e0,0x02c9,0x4001,0x0b89,0x1889,0x6808,0x4900,
    0x2200,0,BL,TAIL,0xbc01,0x4700];
const over=(a,n,b,m)=>a<b+m&&b<a+n;
function prepare(rom){
    const fits=(a,n)=>a>=HEADER&&a<=rom.length-n, h=a=>rom.readUInt16LE(a),w=a=>rom.readUInt32LE(a);
    const sites=new Map(),plans=[];
    const match=(a,seq)=>fits(a,seq.length*2)&&seq.every((v,i)=>{
        const mask=(v&0xf800)===LOAD||v===0x2200?0xff00:v===BL||v===TAIL?0xf800:0xffff;
        return (h(a+i*2)&mask)===v;
    });
    const literal=p=>{const q=((p+4)&~3)+4*(h(p)&255);return fits(q,4)?{q,v:w(q)}:null;};
    const ram=(p,n)=>(p>=0x02000000&&p+n<=0x02040000)||(p>=0x03000000&&p+n<=0x03008000);
    const writeableQueue=(count,rows)=>count!==null&&rows!==null&&!(rows.v&3)&&ram(count.v,1)&&ram(rows.v,240)&&!over(count.v,1,rows.v,240);
    const safePools=(start,n,ps)=>ps.every(x=>x!==null&&!over(start,n,x.q,4));
    const drains=new Map();
    for(const p of find(rom,0xffff,0x2300,HEADER+2,rom.length-58)){
        const a=p-2;if(!match(a,DRAIN))continue;
        const count=literal(a+4),register=literal(a+14),rows=literal(a+16);
        if(!writeableQueue(count,rows)||register===null||register.v!==0x040000d4||
            !safePools(a,60,[count,register,rows]))continue;
        const key=count.v+":"+rows.v;
        if(drains.has(key))drains.set(key,null);else drains.set(key,{a,pools:[count,register,rows]});
        if(drains.size>32)return {sites:new Map(),plans:[]};
    }
    if(!drains.size)return {sites,plans};
    for(const p of find(rom,0xffff,0x21e0,HEADER+6,rom.length-26)){
        const a=p-6;
        if(!fits(a,32)||(h(a+22)&0xf83f)!==0x0012)continue;
        const form=READER.slice();form[11]=h(a+22);
        if(!match(a,form))continue;
        const cal=a+24,prod=cal+4+((h(cal)<<21)>>9)+2*(h(cal+2)&2047);
        if(!match(prod,PRODUCER))continue;
        const table=literal(a+4),dest=literal(a+18),count=literal(prod+10),rows=literal(prod+18),
            n=(h(a+20)&255)*2**(h(a+22)>>>6&31);
        if(!writeableQueue(count,rows)||!safePools(prod,70,[count,rows])||!safePools(a,32,[table,dest]))continue;
        const drain=drains.get(count.v+":"+rows.v);
        if(!drain||a===prod||over(a,32,prod,70)||over(a,32,drain.a,60)||over(prod,70,drain.a,60)||
            n<32||n>2048||(n&31)||(dest.v&31)||dest.v<0x06000000||dest.v+n>0x06010000)continue;
        const tab=table.v-BASE,spans=[[a,32],[prod,70],[drain.a,60]];
        for(const q of [table,dest,count,rows,...drain.pools])spans.push([q.q,4]);
        if((tab&3)||!fits(tab,32)||spans.some(([q,m])=>over(tab,32,q,m)))continue;
        const entries=Array.from({length:8},(_,i)=>w(tab+4*i));
        // A pointer table can overlap the addressed bytes. This proves the
        // pointer lanes only; no DMA backing or payload ownership is emitted.
        if(entries.some(x=>{const z=x-BASE;return (z&1)||!fits(z,n)||spans.some(([q,m])=>over(z,n,q,m));}))continue;
        const slot="((R[0]>>>16)&7)",addr=hex(table.v);
        // R0 still holds the shifted selector when the original LDR
        // executes. Match both proven selector and exact effective address.
        let c="{int i="+slot+";if(R[1]=="+addr+"+i*4){int v=0;switch(i){";
        entries.forEach((x,i)=>{c+="case "+i+":v="+hex(x)+";break;";});
        c+="}R[0]=g.readProvedCartWord(R[1],v);}else R[0]=g.rw(R[1]);}";
        sites.set(BASE+a+16,c);
        plans.push({site:BASE+a+16,source:table.v,destination:dest.v,bytes:n,entries});
        if(plans.length>16)return {sites:new Map(),plans:[]};
    }
    return {sites,plans};
}
module.exports={prepare};
