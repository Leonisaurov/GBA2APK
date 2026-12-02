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
// Distinct signed Q12 family. Match the wrapped update and threshold branch,
// or the exact fixed-point object consumers; require indexed LDRSH and ASR.
// Keep all those instructions except the proven signed load untouched.
function prepareQ12(rom){
    const h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p),sites=new Map(),tables=new Map();
    const quarter=Array.from({length:129},(_,i)=>i===128?4096:Math.trunc(4096*Math.sin(i*Math.PI/256)));
    const expected=Array.from({length:512},(_,i)=>{
        const phase=i&255, v=quarter[phase<=128?phase:256-phase];
        return (i<256?v:-v)&65535;
    });
    const families=[
        {ops:[0x2380,0x3406,0x009b,0x429c,0xdb00,0x2400,null,0x0062,0x5ed3,0x12db],literal:6,read:8,rd:3},
        {ops:[0x9b0e,0x3306,0x001a,0x930e,0x2380,0x009b,0x429a,0xdb01,0x2300,0x930e,0x9a0e,null,0x0052,0x5ed4,0x12e3],literal:11,read:13,rd:4},
        {ops:[0x80da,0x83da,null,0x0042,0x5ed2,0x0053,0x189b,0x131b,0x2b03,0xd100],literal:2,read:4,rd:2},
        {ops:[0x68e2,null,0x0052,0x5ed0,0x22f8,0x7a26,0x00b3,0x18e3,0x589a,0x4692,0x22f0,0x589b,0x3308,0x0fdf,0x18ff,0x12c0],literal:1,read:3,rd:0},
        {ops:[0x4659,0x22dc,0x588a,null,0x0052,0x5ed3,0x12db,0x0018,0x9306],literal:3,read:5,rd:3},
        {ops:[0x22b2,0x0052,0x58a2,null,0x0052,0x5ed3,0x12db,0x0018,0x930b],literal:3,read:5,rd:3},
        {ops:[0x4659,0x0052,0x588a,null,0x0052,0x5ed3,0x12db,0x0018,0x9308],literal:3,read:5,rd:3},
        {ops:[0x2b01,0xd160,0x69c2,null,0x0052,0x5ed3,0x12db,0x0018,0x9302],literal:3,read:5,rd:3},
        {ops:[0x2705,0x9c01,0x6922,null,0x0052,0x5ed0,0x12c0,0x1945],literal:3,read:5,rd:0},
        {ops:[0x6de2,null,0x0052,0x5ed3,0x12d8,0x6da3,0x881a],literal:1,read:3,rd:3},
        {ops:[0x4649,0x0052,0x588a,null,0x0052,0x5ed0,0x12c0],literal:3,read:5,rd:0},
    ];
    for(const f of families)for(const p of find(rom,0xffff,f.ops[0],HEADER,rom.length-2*f.ops.length+1)){
        const hi=p+2*f.ops.length;
        if(!f.ops.every((op,i)=>op===null||h(p+2*i)===op))continue;
        const pc=p+2*f.literal, load=h(pc),pool=((pc+4)&~3)+4*(load&255);
        if((load>>>8)!==0x4b||pool<hi||pool+4>rom.length)continue;
        const base=w(pool),begin=base-ROM,end=begin+1024;
        const intersect=(lo,hi)=>begin<hi&&lo<end;
        if(begin<HEADER||(begin&1)||end>rom.length||intersect(p,hi)||intersect(pool,pool+4))continue;
        if(!tables.has(base))tables.set(base,expected.every((word,i)=>h(begin+2*i)===word));
        if(!tables.get(base))continue;
        sites.set(ROM+p+2*f.read,`R[${f.rd}]=g.q12SineHalf(R[3],R[2],0x${base.toString(16)});`);
        if(sites.size>64)return new Map();
    }
    return sites;
}
module.exports={prepare,prepareQ12};
