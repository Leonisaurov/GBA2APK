"use strict";
const fs=require("fs"),path=require("path");
const BASE=0x08000000,HEADER=0xc0,MAX_GROUPS=16;
const overlaps=(a,n,b,m)=>a<b+m&&b<a+n;
const hex=x=>"0x"+x.toString(16);
const RATE=[0x20f0,0x0300,0x4010,0x0c02,0x2600,0x7222,0x4900,0x1e50,0x0040,0x1840,
    0x8805,0x6125,0x20c6,0x00c0,0x1c29,0xf000,0xf800,0x72e0,0x4800,0x4368,0x4900,
    0x1840,0x4900,0xf000,0xf800,0x1c01,0x6161,0x2080,0x0440,0xf000,0xf800,0x3001,
    0x1040,0x61a0,0x4800,0x8006,0x4c00,0x4800,0x1c29,0xf000,0xf800,0x4240,0x8020];
const PITCH=[0x2804,0xd111,0x2d14,0xd801,0x2500,0xe006,0x1c28,0x3815,0x0600,0x0e05,
    0x2d3b,0xd900,0x253b,0x4800,0x1828,0x7800,0xe033,null,null,null,
    0x2d23,0xd803,0x2000,0x4684,0x2500,0xe008,0x1c28,0x3824,0x0600,0x0e05,0x2d82,0xd902,
    0x2582,0x21ff,0x468c,0x4b00,0x18e8,0x7806,0x4c00,0x220f,0x1c30,0x4010,0x0040,0x1900,0x2700,
    0x5fc1,0x1130,0x1c0e,0x4106,0x1c68,0x18c0,0x7801,0x1c08,0x4010,0x0040,0x1900,0x2200,
    0x5e80,0x1109,0x4108,0x1b80,0x4667,0x4347,0x1c38,0x1200,0x1830,0x2180,0x0109,0x1840,
    0xbcf0,0xbc02,0x4708];
const stepCode=i=>Math.floor(i/12)*16+i%12;
const noiseCode=i=>i<52?(13-(i>>>2))*16+7-(i&3):59-i;

function access(rom){
    const h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p);
    const range=(p,n)=>Number.isInteger(p)&&p>=HEADER&&p+n<=rom.length;
    const body=(p,ops)=>!(p&1)&&range(p,2*ops.length)&&ops.every((op,i)=>{
        if(op===null)return true;
        const mask=(op&0xf800)===0x4800?0xff00:op===0xf000||op===0xf800?0xf800:0xffff;
        return (h(p+i*2)&mask)===op;
    });
    const literal=p=>{
        const l=((p+4)&~3)+(h(p)&255)*4;
        return range(l,4)?{address:l,value:w(l)}:null;
    };
    const call=p=>p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047);
    function matches(word,n){
        if(rom.length<HEADER+n)return [];
        if(rom.matchHalfwords)return rom.matchHalfwords(0xffff,word,HEADER,Math.max(HEADER,rom.length-n+1));
        const list=[];
        for(let p=HEADER;p+n<=rom.length;p+=2)if(h(p)===word)list.push(p);
        return list;
    }
    return {h,range,body,literal,call,matches};
}

function rateSource(a,p){
    if(!a.body(p,RATE))return null;
    const refs=[0x0c,0x24,0x28,0x2c,0x44,0x48,0x4a].map(d=>a.literal(p+d));
    const blk=2*RATE.length;
    if(refs.some(x=>!x||overlaps(x.address,4,p,blk)))return null;
    if(refs[4].value!==0x04000102||refs[5].value!==0x04000100)return null;
    const divide=a.call(p+0x1e);
    if(!a.range(divide,4)||overlaps(divide,4,p,blk)||
        [0x2e,0x3a,0x4e].some(d=>a.call(p+d)!==divide))return null;
    const base=refs[0].value-BASE;
    return a.range(base,4)&&!(base&3)?{p,base,refs}:null;
}

function pitchSource(a,p){
    if(!a.body(p,PITCH))return null;
    const refs=[0x1a,0x46,0x4c].map(d=>a.literal(p+d));
    const blk=2*PITCH.length;
    if(refs.some(x=>!x))return null;
    // The first literal may reside in the unconditional jump's 6-byte gap.
    if(refs.some((x,i)=>overlaps(x.address,4,p,blk)&&!(i===0&&x.address===p+0x24)))return null;
    const [noise,note,coeff]=refs.map(r=>r.value-BASE);
    if((note&3)||coeff!==note+132||noise!==coeff+24||!a.range(note,216))return null;
    return {p,note,coeff,noise,refs};
}

function find(rom){
    const a=access(rom),rates=[],pitches=new Map(),plans=[];
    for(const p of a.matches(RATE[0],2*RATE.length)){
        const r=rateSource(a,p);if(r)rates.push(r);
    }
    if(rates.length===0)return plans;
    for(const p of a.matches(PITCH[0],2*PITCH.length)){
        const q=pitchSource(a,p);if(q){
            if(!pitches.has(q.note))pitches.set(q.note,[]);
            pitches.get(q.note).push(q);
        }
    }
    for(const r of rates){
        for(let count=4;count<=14;count+=2){
            const candidates=pitches.get(r.base+2*count);
            if(!candidates||candidates.length!==1)continue; // no ambiguous geometry
            const q=candidates[0],len=2*count+216;
            if(overlaps(r.p,2*RATE.length,q.p,2*PITCH.length)||overlaps(r.p,2*RATE.length,r.base,len)||overlaps(q.p,2*PITCH.length,r.base,len)||
                [...r.refs,...q.refs].some(x=>overlaps(x.address,4,r.base,len)))continue;
            let valid=true;
            for(let i=0;i<132;i++){
                const half=a.h(q.note+2*(i>>>1)),v=(half>>>(8*(i&1)))&255;
                if(v!==stepCode(i)){valid=false;break;}
            }
            for(let i=0;valid&&i<60;i++){
                const half=a.h(q.noise+2*(i>>>1)),v=(half>>>(8*(i&1)))&255;
                if(v!==noiseCode(i))valid=false;
            }
            if(!valid)continue;
            const periods=[], coeffs=[];
            for(let i=0;i<count;i++)periods.push(a.h(r.base+2*i));
            for(let i=0;i<12;i++)coeffs.push((a.h(q.coeff+2*i)<<16)>>16);
            if(periods.some((v,i)=>v<16||v>4096||(v&3)||i&&v<=periods[i-1])||
                coeffs.some((v,i)=>v< -4096||v>=0||i&&v<=coeffs[i-1]))continue;
            // Beware multiple adjacent lookalikes for a rate site or reused pitch bases.
            plans.push({rate:r.p+0x14,noise:q.p+0x1e,noteA:q.p+0x4a,noteB:q.p+0x66,coeffA:q.p+0x5a,
                coeffB:q.p+0x72,base:BASE+r.base,note:BASE+q.note,coeff:BASE+q.coeff,noiseBase:BASE+q.noise,
                periods,coeffs});
        }
    }
    const sites=p=>[p.rate,p.noise,p.noteA,p.noteB,p.coeffA,p.coeffB];
    return plans.filter(p=>plans.every(q=>q===p||sites(p).every(s=>!sites(q).includes(s)))).slice(0,MAX_GROUPS);
}
function prepare(rom){
    const plans=find(rom),sites=new Map();
    const put=(key,expr)=>sites.set(BASE+key,expr);
    for(const [i,p] of plans.entries()){
        const cls="NativeDirectSoundTables";
        put(p.rate,`R[5]=${cls}.period${i}(g,R[0],R[2]-1);`);
        put(p.noise,`R[0]=${cls}.noise${i}(g,R[0],R[5]);`);
        put(p.noteA,`R[6]=${cls}.note${i}(g,R[0],R[5]);`);
        put(p.noteB,`R[1]=${cls}.note${i}(g,R[0],R[5]+1);`);
        put(p.coeffA,`R[1]=${cls}.coeff${i}(g,R[0]+R[7],R[6]&15);`);
        put(p.coeffB,`R[0]=${cls}.coeff${i}(g,R[0]+R[2],R[1]&15);`);
    }
    return {plans,sites};
}
function emit(dir,plans){
    const lines=["package com.gba2apk.game;","final class NativeDirectSoundTables {"];
    for(const [i,p] of plans.entries()){
        lines.push(`    private static final int[] PERIOD${i}={${p.periods.join(",")}};`,
            `    private static final int[] COEFF${i}={${p.coeffs.join(",")}};`);
        for(const [name,base,len,stride,expr,fallback] of [
            ["period",p.base,p.periods.length,2,`PERIOD${i}[i]`,"ldrh"],
            ["coeff",p.coeff,12,2,`COEFF${i}[i]`,"ldrsh"],
            ["note",p.note,132,1,"(i/12)*16+i%12","rb"],
            ["noise",p.noiseBase,60,1,"i<52?(13-(i>>>2))*16+7-(i&3):59-i","rb"]
        ]){
            lines.push(`    static int ${name}${i}(Game g,int a,int i){`,
                `        if(i<0||i>=${len}||a!=${hex(base)}+i*${stride})return g.${fallback}(a);`,
                `        return ${expr};`,"    }");
        }
    }
    lines.push("}");
    fs.writeFileSync(path.join(dir,"NativeDirectSoundTables.java"),lines.join("\n")+"\n",{flag:"wx"});
}
module.exports={find,prepare,emit};

// Adjacent copies of a three-rate buffer-offset profile. A candidate is
// tied to the byte selector, one FIFO DMA reconfiguration, and the
// paired destination/enable writes. No sample memory becomes readable.
module.exports.pairedFifoOffsets=function pairedFifoOffsets(rom){
    const findHalf=require("./halfword-candidates"),{preservesArgument}=require("./sprite-layout");
    const a=access(rom),h=a.h,w=p=>rom.readUInt32LE(p),r=(op,s)=>op>>>s&7,sites=new Map();
    let count=0;
    for(const p of findHalf(rom,0xffc0,0x0080,HEADER+28,rom.length-21)){
        const shift=h(p),ix=shift&7,mode=r(shift,3),ld=h(p+2),table=r(ld,8),load=h(p+4),
            out=load&7,add=h(p+6),source= r(add,3)===out?r(add,6):r(add,3),
            mkS=h(p+8),wrS=h(p+10),move=h(p+12),fifo=move&7,sub=h(p+14),diff=sub&255,
            mkD=h(p+16),wrD=h(p+18),enable=h(p+20),ctl=r(wrS,3),control=enable&7;
        if(ix===mode||(ld&0xf800)!==0x4800||table===ix||table===ctl||
            load!==(0x5800|ix<<6|table<<3|out)||(add&0xfe07)!==(0x1800|out)||
            source===out||source===table||![r(add,3),r(add,6)].includes(out)||
            (mkS&0xf8ff)!==0x2002||wrS!==(0x5000|r(mkS,8)<<6|ctl<<3|out)||
            r(mkS,8)===out||r(mkS,8)===ctl||move!==(ctl<<3|fifo)||fifo===ctl||
            (sub&0xff00)!==(0x3800|fifo<<8)||![34,38].includes(diff)||
            (mkD&0xf8ff)!==0x2006||wrD!==(0x5000|r(mkD,8)<<6|ctl<<3|fifo)||
            r(mkD,8)===fifo||r(mkD,8)===ctl||ctl===control||ctl===mode||(enable&0xfff8)!==(0x8180|ctl<<3))continue;
        let byteMode=false,base=null,halfControl=null,liveCtl=true,liveControl=true;
        for(let q=p-2;q>=p-46&&a.range(q-2,4);q-=2){
            const op=h(q),prev=h(q-2);
            if(base===null&&liveCtl&&(op&0xff00)===(0x4800|ctl<<8)&&h(q+2)>>>11===0x10&&r(h(q+2),3)===ctl)
                base=a.literal(q)?.value??0;
            if(halfControl===null&&liveControl&&(op&0xff00)===(0x4800|control<<8)&&h(q+2)===(0x8000|ctl<<3|control))
                halfControl=a.literal(q)?.value??0;
            if(!byteMode&&(op&0xfe07)===(0x5c00|mode)){
                const k=r(op,6),disp=prev&255;
                if((prev&0xff00)===(0x2000|k<<8)&&disp>=16&&disp<=120)
                    byteMode=true;
            }else if(!byteMode&&!preservesArgument(op,mode)){
                // Instructions may set flags, but no unrelated write
                // to the mode register may precede the shift.
                break;
            }
            if(byteMode&&base!==null&&halfControl!==null)break;
            if(!preservesArgument(op,ctl))liveCtl=false;
            if(!preservesArgument(op,control))liveControl=false;
        }
        if(!byteMode||base!==0x040000c6||![0xb640,0xf640].includes(halfControl&65535))continue;
        const l=a.literal(p+2),off=(l?.value??0)-BASE;
        if((off&3)||!a.range(off-12,28)||overlaps(off-12,28,p-46,68)||
            overlaps(off-12,28,l.address,4))continue;
        const values=[w(off),w(off+4),w(off+8)];
        if(values.some((v,i)=>v<64||v>4096||(v&15)!==0||i>0&&v<=values[i-1]||w(off-12+4*i)!==v)||
            w(off+12)>=values[0])continue;
        sites.set(BASE+p+4,{
            guard:`R[${table}]==0x${l.value.toString(16)}u&&(R[${ix}]==0||R[${ix}]==4||R[${ix}]==8)`,
            assignment:`R[${out}]=R[${ix}]==0?${values[0]}:R[${ix}]==4?${values[1]}:${values[2]};`
        });
        if(++count===16)break;
    }
    return {sites,count};
};
