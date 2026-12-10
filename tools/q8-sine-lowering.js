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
            else if((v&0xfc00)===0x4000){
                // Scalar Thumb ALU instructions do not touch the other
                // low registers. A MUL/NEG/etc may destroy a pointer in
                // its own destination; TST/CMP/CMN only update flags.
                const alu=v>>>6&15;
                if(alu!==8&&alu!==10&&alu!==11)mark(d,false);
            }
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
        // Signed scene offsets sourced from a wrapped stack/owner phase,
        // a scaled owner field, or a caller's stack phase respectively.
        {ops:[0x9b0f,0x3306,0x001a,0x930f,0x2380,0x009b,0x429a,0xdb01,0x2300,0x930f,0x9a0f,null,0x0052,0x5ed6,null,0x22ce,0x81a3,0x2300,0x12f6],literal:11,read:13,rd:6,extraLiteral:[14,3]},
        {ops:[0x2280,0x6c33,0x3306,0x0092,0x4293,0xdb00,0x2300,null,0x6433,0x005b,0x5e9b,0x12d8,0x6b73,0x9001],literal:7,read:10,rd:3,baseReg:2,offsetReg:3},
        {ops:[0x22b2,0x4445,0x46a8,0x0ff3,0x199b,0x0052,0x58a2,0x105b,0x4498,null,0x0052,0x5ed0,0x0033,0x3308,0x0fde,0x18f6,0x12c0,0x1076,0x1836],literal:9,read:11,rd:0},
        {ops:[0x9b04,null,0x005b,0x5ed5,0x12ed,0x0028,0x9213],literal:1,read:3,rd:5,baseReg:2,offsetReg:3},
    ];
    function checkedTable(base){
        const begin=base-ROM;
        if(begin<HEADER||(begin&1)||begin+1024>rom.length)return false;
        if(!tables.has(base))tables.set(base,expected.every((word,i)=>h(begin+2*i)===word));
        return tables.get(base);
    }
    function addRead(at,code){
        const prev=sites.get(at);
        sites.set(at,prev!==undefined&&prev!==code?null:code);
    }
    for(const f of families)for(const p of find(rom,0xffff,f.ops[0],HEADER,rom.length-2*f.ops.length+1)){
        const hi=p+2*f.ops.length;
        if(!f.ops.every((op,i)=>op===null||h(p+2*i)===op))continue;
        const pc=p+2*f.literal, load=h(pc),pool=((pc+4)&~3)+4*(load&255);
        const baseReg=f.baseReg??3, offsetReg=f.offsetReg??2;
        if((load>>>8)!==0x48+baseReg||pool<hi||pool+4>rom.length)continue;
        let extraPool=-4;
        if(f.extraLiteral){
            const [i,r]=f.extraLiteral, a=p+2*i,v=h(a);
            extraPool=((a+4)&~3)+4*(v&255);
            if((v>>>8)!==0x48+r||extraPool<hi||extraPool+4>rom.length||extraPool===pool)continue;
        }
        const base=w(pool),begin=base-ROM,end=begin+1024;
        const intersect=(lo,hi)=>begin<hi&&lo<end;
        if(begin<HEADER||(begin&1)||end>rom.length||intersect(p,hi)||intersect(pool,pool+4)||intersect(extraPool,extraPool+4))continue;
        if(!checkedTable(base))continue;
        addRead(ROM+p+2*f.read,`R[${f.rd}]=g.q12SineHalf(R[${baseReg}],R[${offsetReg}],0x${base.toString(16)});`);
        if(sites.size>64)return new Map();
    }
    // Object affine matrix: both lanes share a stack-published base. The
    // second coordinate wraps by construction instead of using the adjacent
    // ROM. Require all four signed outputs and the exact phase extraction.
    const affine=[0x9a03,0x0412,0x0dd2,0x0050,0x3280,0x9c0c,0x05d2,0x0d92,0x5f00,0x3b01,0x5f12,
        0x3bff,0x0014,0x435c,0x0149,0x4451,0x1324,0x80cc,0x4244,0x4363,0x131b,0x81cb,0x4643,
        0x1100,0x1112,0x82c8,0x83ca];
    for(const p of find(rom,0xffff,affine[0],HEADER,rom.length-2*affine.length+1)){
        const end=p+2*affine.length;
        if(!affine.every((op,i)=>h(p+2*i)===op))continue;
        const candidates=new Set();
        for(let a=Math.max(HEADER,p-1024);a+12<p;a+=2){
            if(h(a)!==0x46da||h(a+2)!==0x4693||h(a+6)!==0x4699||h(a+10)!==0x930c)continue;
            const load=h(a+8), pool=((a+12)&~3)+4*(load&255);
            if((h(a+4)>>>8)!==0x4b||(load>>>8)!==0x4b||pool<end||pool+4>rom.length)continue;
            const base=w(pool),lo=base-ROM,hi=lo+1024;
            if((lo<pool+4&&pool<hi)||(lo<end&&a<hi)||!checkedTable(base))continue;
            candidates.add(base);
        }
        if(candidates.size!==1)continue;
        const base=[...candidates][0].toString(16);
        // The runtime also compares R4 to the catalog base, including when
        // some other path overwrote the stack slot. False guards use the
        // original signed halfword load and effective address.
        addRead(ROM+p+16,`R[0]=g.q12SineHalf(R[4],R[0],0x${base});`);
        addRead(ROM+p+20,`R[2]=g.q12SineHalf(R[4],R[2],0x${base});`);
        if(sites.size>64)return new Map();
    }
    for(const [site,code] of sites)if(code===null)sites.delete(site);
    return sites;
}
module.exports={prepare,prepareQ12};
