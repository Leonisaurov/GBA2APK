"use strict";
const fs=require("node:fs"),path=require("node:path"),find=require("./halfword-candidates");
const ROM=0x08000000,hex=x=>"0x"+x.toString(16);
const LINEAR=Array.from({length:120},(_,n)=>Math.round(2048*Math.pow(2,n/12)));
const AMIGA=[13696,12928,12192,11520,10848,10240,9664,9120,8608,8128,7680,7256];
const FRACTION=[
    Array.from({length:257},(_,i)=>Math.round(65536*(2**(i/192)-1))&65535),
    Array.from({length:257},(_,i)=>Math.min(65535,Math.round(65536*2**(-i/192)))),
];
const Q6=Array.from({length:65},(_,n)=>Math.round(64*Math.sin(n*Math.PI/128)));
const wave=n=>{const x=n&127,v=Q6[x<=64?x:128-x];return n<128?v:-v;};
function sineSites(rom){
    const sites=new Map(),checked=new Map(),h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p);
    const forms=[
        {base:4,phase:3,dst:4,read:2,before:[0x7b0c,0x191b,0x061b,0x0e1b,0x734b],
            after:[0x56e4,0x7acb,0x4363,0x7e12,0x1219,0x2b00,0xda05,0x4249]},
        {base:1,phase:2,dst:2,read:6,before:[0x7982,0x1852,0x0612],
            after:[0x0e12,0x81e2,0x568a,0x4353,0x7e32,0x15d9,0x2b00,0xdb4c]},
        {base:3,phase:1,dst:1,read:4,before:[0x79a1,0x092b,0x009b,0x185b,0x71a3],
            after:[0x79a1,0x5659,0x230f,0x402b,0x434b,0x099b,0x0712,0xd500]},
    ];
    for(const f of forms)for(const p of find(rom,0xff00,0x4800|(f.base<<8),0xca,rom.length-17)){
        if(!f.before.every((op,i)=>h(p-2*f.before.length+2*i)===op)||
            !f.after.every((op,i)=>h(p+2+2*i)===op))continue;
        const pool=((p+4)&~3)+4*(h(p)&255),end=p+2+2*f.after.length;
        if(pool<end||pool+4>rom.length)continue;
        const base=w(pool),b=base-ROM;
        const intersects=(lo,hi)=>b+256>lo&&b<hi;
        if(b<0xc0||b+256>rom.length||intersects(p-2*f.before.length,end)||intersects(pool,pool+4))continue;
        if(!checked.has(base)){
            let exact=true;
            for(let k=0;k<256&&exact;k++)exact=rom.readUInt8(b+k)===(wave(k)&255);
            checked.set(base,exact);
        }
        if(!checked.get(base))continue;
        sites.set(ROM+p+f.read,{
            guard:`R[${f.base}]==${hex(base)}&&R[${f.phase}]>=0&&R[${f.phase}]<256`,
            assignment:`R[${f.dst}]=NativeMaxmodPitch.sine(R[${f.phase}]);`,
        });
        if(sites.size>32)return new Map();
    }
    return sites;
}
function fractionSites(rom){
    const sites=new Map(),tables=new Map(),h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p);
    const forms=[
        {kind:0,literal:6,load:10,base:3,dst:3,shape:[0x29bf,0xd900,0x0040,null,0x0049,0x5acb,0x0942,0x4353,
            0x0adb,0x1818,0x0d43,0xd001,0x2080,0x0380,0x4770,0x46c0]},
        {kind:1,literal:4,load:10,base:2,dst:0,shape:[0x0752,0xd506,null,0x0049,0x0943,0x5a88,0x4358,0x0ac0,
            0x4770,0x0109,0x1808,0x0d43,0xd0fa,0x2080,0x0380,0xe7f7]},
    ];
    for(const f of forms)for(const p of find(rom,0xffff,f.shape[0],0xc0,rom.length-33)){
        if(!f.shape.every((op,i)=>op===null?(h(p+2*i)&0xff00)===(0x4800|f.base<<8):h(p+2*i)===op))continue;
        const atLdr=p+f.literal,literal=((atLdr+4)&~3)+4*(h(atLdr)&255);
        if(literal<p+32||literal+4>rom.length)continue;
        const base=w(literal),at=base-ROM,len=FRACTION[f.kind].length*2;
        if((at&1)||at<0xc0||at+len>rom.length||
            at<p+32&&at+len>p||at<literal+4&&at+len>literal)continue;
        if(!tables.has(base)){
            const deltas=[];
            for(const [idx,expected] of FRACTION[f.kind].entries()){
                const diff=h(at+2*idx)-expected;
                if(diff)deltas.push({idx,diff});
            }
            // Keep exact, sparse quirks of a linked fixed-point table; reject
            // unrelated neighboring ranges instead of storing arbitrary ROM.
            if(deltas.length>8||deltas.some(({idx,diff})=>idx===0||Math.abs(diff)>1024))continue;
            tables.set(base,{kind:f.kind,deltas});
        }
        if(tables.get(base).kind!==f.kind)continue;
        sites.set(ROM+p+f.load,{guard:`R[${f.base}]==${hex(base)}&&R[1]>=0&&R[1]<514&&(R[1]&1)==0`,
            assignment:`R[${f.dst}]=NativeMaxmodPitch.fraction${base}(R[1]>>>1);`});
        if(sites.size>16)return {sites:new Map(),tables:new Map()};
    }
    return {sites,tables};
}
// This linked Maxmod variant places period, semitone, modulo and octave
// projections together. Verify all entries before substituting four operands.
function prepare(rom,banks){
    const sites=new Map(),h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p),b=p=>rom.readUInt8(p);
    const exact=[
        0xe5d03018,0xe3130004,0xe59f3048,0x0a000002,0xe0833102,0xe5930060,0xe12fff1e,0xe0830002,
        0xe5d00258,0xe92d4010,0xe1a00080,0xe283ed09,0xe19e00b0,0xe59fe020,0xe000009e,0xe0833122,
        0xe5d332c5,0xe3510000,0xe1a00350,null,0xe8bd4010,0xe12fff1e,
    ];
    const used=new Set(),checked=new Map();
    for(const bank of banks){
        const {source,dest,bytes}=bank,s=source-ROM;
        if((source|dest)&3||s<0xc0||!Number.isInteger(bytes)||s+bytes>rom.length||
            dest<0x03000000||dest+bytes>0x03007ffc)continue;
        const arm=new Set((bank.instructions??[]).filter(x=>!x.thumb&&x.width===4).map(x=>x.offset));
        for(const off of arm){
            if(off<0||(off&3)||off+96>bytes||w(s+off)!==exact[0])continue;
            if(!exact.every((word,i)=>{
                const at=off+4*i;
                return arm.has(at)&&(word===null?w(s+at)>>>24===0x1b:w(s+at)===word);
            }))continue;
            const base=w(s+off+88),p=base-ROM;
            if(p<0xc0||(p&3)||p+739>rom.length||
                p+739>s+off&&p+96<s+off+96||w(s+off+92)!==133808)continue;
            if(!checked.has(base))checked.set(base,
                LINEAR.every((v,i)=>w(p+96+4*i)===v)&&AMIGA.every((v,i)=>h(p+576+2*i)===v)&&
                Array.from({length:109},(_,i)=>b(p+600+i)===i%12).every(Boolean)&&
                Array.from({length:30},(_,i)=>b(p+709+i)===Math.floor(i/3)).every(Boolean));
            if(!checked.get(base))continue;
            const bounds=n=>`R[2]>=0&&R[2]<${n}`,baseHex=hex(base);
            const rows=[
                [20,`${bounds(120)}&&R[3]==${baseHex}+4*R[2]`,"R[0]=NativeMaxmodPitch.linear(R[2]);","linear"],
                [32,`${bounds(109)}&&R[3]==${baseHex}&&R[0]==${baseHex}+R[2]`,"R[0]=R[2]%12;",null],
                [48,`${bounds(109)}&&R[3]==${baseHex}&&R[14]==${hex(base+576)}&&R[0]==2*(R[2]%12)`,
                    "R[0]=NativeMaxmodPitch.amiga(R[2]%12);","amiga"],
                [64,`${bounds(120)}&&R[3]==${baseHex}+(R[2]>>>2)`,"R[3]=R[2]/12;",null],
            ];
            for(const [delta,guard,assignment,type] of rows){
                sites.set(`${source}:${dest}:${off+delta}`,{guard,assignment});
                if(type)used.add(type);
            }
            if(sites.size>64)return {sites:new Map()};
        }
    }
    return {sites,used,sine:sineSites(rom),fraction:fractionSites(rom)};
}
function emit(dir,plan){
    if(!plan?.sites.size&&!plan?.sine?.size&&!plan?.fraction?.sites.size)return;
    const out=["package com.gba2apk.game;","final class NativeMaxmodPitch {"];
    for(const [name,values] of [["linear",LINEAR],["amiga",AMIGA]])if(plan.used.has(name)){
        out.push(`private static final int[] T_${name}={${values.join(",")}};`,
            `static int ${name}(int index){return T_${name}[index];}`);
    }
    if(plan.sine?.size)out.push(`private static final byte[] Q6={${Q6.join(",")}};`,
        "static int sine(int n){int p=n&127,v=Q6[p<=64?p:128-p];return n<128?v:-v;}");
    if(plan.fraction?.sites.size){
        for(const kind of new Set([...plan.fraction.tables.values()].map(v=>v.kind)))
            out.push(`private static final int[] Q16_${kind}={${FRACTION[kind].join(",")}};`);
        for(const [base,{kind,deltas}] of plan.fraction.tables){
            const delta=deltas.reduceRight((tail,{idx,diff})=>`(i==${idx}?${diff}:${tail})`,"0");
            out.push(`static int fraction${base}(int i){return Q16_${kind}[i]+${delta};}`);
        }
    }
    fs.writeFileSync(path.join(dir,"NativeMaxmodPitch.java"),out.concat("}").join("\n")+"\n",{flag:"wx"});
}
module.exports={prepare,emit};
