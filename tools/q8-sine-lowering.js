"use strict";
const find=require("./halfword-candidates");
const ROM=0x08000000,HEADER=0xc0,N=320;
function sample(i){
    const phase=i&127,quarter=phase<=64?phase:128-phase;
    const v=quarter===64?256:Math.floor(256*Math.sin(quarter*Math.PI/128));
    return i&128?-v:v;
}
// Bound provenance to straight-line low-register address construction. Only
// a recognized literal plus scalar offsets may keep a table reference.
function prepare(rom){
    const h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p),sites=new Map(),tables=new Map();
    const valid=(p,n)=>p>=HEADER&&p+n<=rom.length;
    const expected=Array.from({length:N},(_,i)=>sample(i)&65535);
    function table(base){
        const off=base-ROM;
        if((off&1)||!valid(off,N*2))return false;
        if(!tables.has(base)){
            tables.set(base,h(off)===0&&h(off+2)===6&&h(off+128)===256&&
                expected.every((v,i)=>h(off+2*i)===v));
        }
        return tables.get(base);
    }
    if(!valid(HEADER,6))return sites;
    for(const p of find(rom,0xf800,0x4800,HEADER,rom.length-5)){
        const op=h(p),pool=((p+4)&~3)+4*(op&255),reg=(op>>>8)&7;
        if(!valid(pool,4))continue;
        const base=w(pool),tableOff=base-ROM;
        if(!table(base))continue;
        const overlaps=(x,n)=>x<tableOff+2*N&&tableOff<x+n;
        if(overlaps(p,2)||overlaps(pool,4))continue;
        let mask=1<<reg;
        const ptr=r=>(mask&(1<<r))!==0;
        function mark(r,yes){mask=yes?mask|(1<<r):mask&~(1<<r);}
        for(let q=p+2;mask&&q<pool&&q<=p+34&&valid(q,2)&&!overlaps(q,2);q+=2){
            const v=h(q),d=v&7,s=(v>>>3)&7,t=(v>>>6)&7,fmt=v&0xf800;
            if(fmt===0x1800){
                const imm=(v&0x400)!==0,sub=(v&0x200)!==0;
                mark(d,imm?ptr(s):sub?ptr(s)&&!ptr(t):ptr(s)!==ptr(t));
            }else if(fmt===0x3000||fmt===0x3800||fmt===0x2800){
                // ADD/SUB immediate retain the low-register provenance; CMP writes none.
            }else if(fmt===0x2000||fmt===0x4800)mark((v>>>8)&7,false);
            else if(fmt<=0x1000)mark(d,fmt===0&&t===0&&((v>>>9)&3)===0&&ptr(s));
            else if(fmt===0x8800||(v&0xfe00)===0x5a00||(v&0xfe00)===0x5e00){
                const immediate=fmt===0x8800,signed=(v&0xfe00)===0x5e00;
                if(immediate?ptr(s):ptr(s)!==ptr(t)){
                    const address=immediate?`R[${s}]+${2*((v>>>6)&31)}`:`R[${s}]+R[${t}]`;
                    const code=`R[${d}]=g.q8SineHalf(${address},0x${base.toString(16)},${signed});`;
                    const at=ROM+q,previous=sites.get(at);
                    sites.set(at,previous!==undefined&&previous!==code?null:code);
                }
                mark(d,false);
            }else if(fmt===0x6800||fmt===0x7800||(v&0xfe00)===0x5600||(v&0xfe00)===0x5800||
                     (v&0xfe00)===0x5c00)mark(d,false); // Other loads give untracked values.
            else break;
        }
    }
    for(const [site,code] of sites)if(code===null)sites.delete(site);
    return sites;
}
module.exports={prepare};
