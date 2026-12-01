"use strict";
const fs=require("fs"),path=require("path");
const BASE=0x08000000,HEADER=0xc0,MAX_TEMPLATE=8;
const overlaps=(a,n,b,m)=>a<b+m&&b<a+n;
const hex=x=>"0x"+x.toString(16);

const setupGap=op=>op===0x46c0||(op&0xf800)===0x2000||(op&0xffc0)===0x1c00;
function inspect(rom,callSite,initializerSite=callSite-0x1a){
    const h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p),b=p=>h(p&~1)>>>((p&1)*8)&255;
    const range=(p,n)=>Number.isInteger(p)&&p>=HEADER&&p+n<=rom.length;
    function shape(p,pattern){
        return !(p&1)&&range(p,pattern.length*2)&&pattern.every((op,i)=>{
            if(op===null)return true;
            const mask=(op&0xf800)===0x4800?0xff00:op===0xf000||op===0xf800?0xf800:0xffff;
            return (h(p+2*i)&mask)===op;
        });
    }
    function literalRef(p){
        const ref=((p+4)&~3)+(h(p)&255)*4;
        return range(ref,4)?{ref,value:w(ref)}:null;
    }
    const literal=p=>literalRef(p)?.value??null;
    const bl=p=>p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047);
    // The caller installs a 52-byte template, then initializes two slots with
    // the same audio-player ABI. No general memcpy replacement exists.
    if(!shape(callSite-6,[null,null,0x2234,0xf000,0xf800,0x2500,0x2600,0x01a8,0x4900,
        0x1840,0x4c00,0x1934,0x1c21,0x2202,0xf000,0xf800,0x2000,0x6220,0x36a0,0x3501,0x2d01,
        0xddf0]))return null;
    const begin=initializerSite+20;
    if(begin>callSite-6||callSite-6-begin>16||!shape(initializerSite,[0xf000,0xf800])||
        bl(initializerSite)!==bl(callSite+0x16))return null;
    for(let q=begin;q<callSite-6;q+=2)if(!setupGap(h(q)))return null;
    const first=h(callSite-6)&0xff00,second=h(callSite-4)&0xff00;
    if(!((first===0x4800&&second===0x4900)||(first===0x4900&&second===0x4800)))return null;
    const refs=[literalRef(first===0x4800?callSite-6:callSite-4),
                literalRef(first===0x4900?callSite-6:callSite-4)];
    if(refs.some(r=>!r||overlaps(r.ref,4,begin,callSite+38-begin)))return null;
    const copy=bl(callSite),dest=refs[0].value,source=refs[1].value,len=52;
    const p=source-BASE;
    if(!dest||!source||(dest|source)&3||!range(p,len)||
        !(dest>=0x02000000&&dest+len<=0x02040000||dest>=0x03000000&&dest+len<=0x03008000))return null;
    const copyShape=[0xb530,0x1c05,0x1c2c,0x1c0b,0x2a0f,0xd919,0x1c18,0x4328,0x2103,0x4008,
        0x2800,0xd113,0x1c29,0xcb01,0xc101,0xcb01,0xc101,0xcb01,0xc101,0xcb01,0xc101,0x3a10,
        0x2a0f,0xd8f4,0x2a03,0xd904,0xcb01,0xc101,0x3a04,0x2a03,0xd8fa,0x1c0c,
        0x3a01,0x2001,0x4240,0x4282,0xd007,0x1c01,0x7818,0x7020,0x3301,0x3401,
        0x3a01,0x428a,0xd1f8,0x1c28,0xbd30];
    if(!shape(copy,copyShape)||overlaps(copy,94,p,len)||overlaps(begin,callSite+38-begin,p,len)||
        refs.some(r=>overlaps(r.ref,4,p,len)||overlaps(r.ref,4,copy,94)))return null;
    // Cross-check the mutable template consumer. It copies the same record out
    // of RAM, replaces the voice group, fixes both stream pointers plus the
    // command's branch pointer, and calls the sequence start routine.
    let linked=false,toneConsumer=null;
    for(let q=Math.max(HEADER,callSite-0x4000)&~1;q<=Math.min(rom.length-90,callSite+0x4000);q+=2){
        if((h(q)&0xff00)!==0x4800)continue;
        if(!shape(q,[0x4800,0x4682])||literal(q)!==dest)continue;
        if(!shape(q+0x44,[0x2034,0x4344,0x19e6,0x1c30,0x4651,0x2234,0xf000,0xf800,
            0x1d38,0x1820,0x4649,0x6001,0x1c39,0x3108,0x1861,0x1c38,0x3011,0x1820,0x6008,
            0x1c39,0x310c,0x1861,0x1c38,0x3018,0x1820,0x6008,0x1c38,0x3014,0x1820,
            0x1c39,0x311a,0x1864,0x6004,0x4800,0x6368,0x1c28,0x1c31,0xf000,0xf800]))continue;
        if(bl(q+0x50)!==copy||overlaps(q,0x92,p,len))continue;
        const start=bl(q+0x8e);
        if(overlaps(start,0x92,p,len)||!shape(start,[0xb5f0,0x4647,0xb480,0x1c05,0x1c0f,0x6b69,0x4800,0x4281,0xd161,
            0x7ae8,0x78ba])||!shape(start+0x4e,[0x6878,0x6328])||
            !shape(start+0x86,[0x00b1,0x1c38,0x3008,0x1840,0x6800,0x6420]))continue;
        linked=true;
        if(shape(q-24,[0xb5f0,0x4657,0x464e,0x4645,0xb4e0,0x4681]))toneConsumer=BASE+q-24;
        break;
    }
    if(!linked)return null;

    // Declarative layout proved above: sequence header, reserved pointers
    // patched by the consumer, two track entry points, and one shared suffix.
    const byte=i=>b(p+i),u7=i=>byte(i)<128;
    const header={tracks:byte(0),blocks:byte(1),priority:byte(2),reverb:byte(3),voice:w(p+4)};
    const reserved=[8,12,20,32];
    if(header.tracks<1||header.tracks>2||header.blocks!==0||header.reverb>=128||
        (header.voice&3)||!range(header.voice-BASE,12)||
        overlaps(header.voice-BASE,12,p,len)||reserved.some(i=>w(p+i)!==0)||
        [16,50,51].some(i=>byte(i)!==0))return null;
    const fixed=[[17,0xc8],[19,0xb2],[24,0xc8],[26,0xbd],[28,0xbe],[30,0xcd],[31,13],
        [36,0xcd],[37,7],[39,0xbf],[41,0xcf],[44,0xcd],[45,12],[48,0xce],[49,0xb1]];
    if(fixed.some(([i,v])=>byte(i)!==v)||![18,25,27,29,38,40,42,43,46,47].every(u7))return null;
    const voice=header.voice-BASE,kind=b(voice),key=b(voice+1);
    const wave=w(voice+4);
    if(![0,8,128].includes(kind)||key>127||wave&3||!range(wave-BASE,4)||overlaps(wave-BASE,4,p,len))return null;
    return {source,dest,toneConsumer,returnPc:BASE+callSite+5,loads:[26,30,34,38,52].map(off=>BASE+copy+off),header,
        config:{rangeA:byte(18),rangeB:byte(25),instrument:byte(27),volume:byte(29),
            extension:byte(38),pan:byte(40),key:byte(42),velocity:byte(43),extensionArg:byte(46)+256*byte(47)}};
}
function prepare(rom,players){
    const plans=[],sites=new Map();
    for(const player of players){
        const initializerSite=player.read-BASE+8,begin=initializerSite+20;
        let proof=null;
        for(let off=0;off<=16;off+=2){
            const pc=begin+off;
            if(pc+2>rom.length)break;
            if(!setupGap(rom.readUInt16LE(pc))){
                proof=inspect(rom,pc+6,initializerSite);
                break;
            }
        }
        if(!proof)continue;
        const id=plans.push(proof)-1;
        proof.loads.forEach((pc,slot)=>{
            if(!sites.has(pc))sites.set(pc,[]);
            sites.get(pc).push({id,slot,returnPc:proof.returnPc});
        });
        if(plans.length>=MAX_TEMPLATE)break;
    }
    for(const [pc,choices] of sites){
        const expr=choices.map(({id,slot,returnPc})=>
            `R[14]==${hex(returnPc)} ? NativeAudioSequenceTemplate.load${id}(g,R[3],R[5],R[2],${slot}) : `).join("");
        sites.set(pc,`R[0]=${expr}g.rw(R[3]); R[3]+=4;`);
    }
    return {plans,sites};
}
function emit(dir,plans){
    const lines=["package com.gba2apk.game;","final class NativeAudioSequenceTemplate {",
        "    private static int pack(int a,int b,int c,int d){return a|(b<<8)|(c<<16)|(d<<24);}"];
    for(const [id,p] of plans.entries()){
        const h=p.header,c=p.config;
        lines.push(`    static int load${id}(Game g,int from,int dest,int remaining,int slot){`,
            `        int off=from-${hex(p.source)};`,
            `        if(dest!=${hex(p.dest)}||off<0||off>=52||(off&3)!=0)return g.rw(from);`,
            "        int word=off>>>2;",
            "        if(slot!=(word==12?4:word&3)||remaining!=52-16*(word>>>2))return g.rw(from);",
            "        switch(word){",
            `        case 0:return pack(${h.tracks},${h.blocks},${h.priority},${h.reverb});`,
            `        case 1:return ${hex(h.voice)};`,
            "        case 2:case 3:case 5:case 8:return 0;",
            `        case 4:return pack(0,0xc8,${c.rangeA},0xb2);`,
            `        case 6:return pack(0xc8,${c.rangeB},0xbd,${c.instrument});`,
            `        case 7:return pack(0xbe,${c.volume},0xcd,13);`,
            `        case 9:return pack(0xcd,7,${c.extension},0xbf);`,
            `        case 10:return pack(${c.pan},0xcf,${c.key},${c.velocity});`,
            `        case 11:return pack(0xcd,12,${c.extensionArg&255},${c.extensionArg>>>8});`,
            "        case 12:return pack(0xce,0xb1,0,0);",
            "        default:throw new AssertionError();",
            "        }","    }");
    }
    lines.push("}");
    fs.writeFileSync(path.join(dir,"NativeAudioSequenceTemplate.java"),lines.join("\n")+"\n",{flag:"wx"});
}
module.exports={inspect,prepare,emit};
