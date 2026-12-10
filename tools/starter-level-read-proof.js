"use strict";
const ROM=0x08000000,over=(a,n,b,m)=>a<b+m&&b<a+n,hex=x=>"0x"+x.toString(16);

// Resolve only the native initial level loop, not arbitrary level/XP data.
// The host publishes immutable thresholds; native comparison picks the level.
function discover(rom,{give,experience,includeCalc=false}={},isProtected=()=>false){
    if(give?.kind!=="starter-give-native"||experience?.kind!=="starter-experience-cell-proof"||
        experience.give!==give||give.species?.length!==3||experience.rows?.length!==3||typeof isProtected!=="function")return null;
    const {box,create,calc,give:grant}=give.native??{},wrapper=give.records?.[0]?.target-1,level=experience.level;
    const fit=(p,n)=>Number.isInteger(p)&&Number.isInteger(n)&&n>0&&p>=ROM+0xc0&&p<=ROM+rom.length-n;
    const b=p=>rom.readUInt8(p-ROM),h=p=>rom.readUInt16LE(p-ROM),w=p=>rom.readUInt32LE(p-ROM);
    const eq=(p,a)=>!(p&1)&&fit(p,a.length*2)&&a.every((v,i)=>h(p+2*i)===v);
    const bl=p=>fit(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    const lit=(p,i)=>{
        if(!fit(p,2)||(h(p)&0xff00)!==(0x4800|i<<8))return null;
        const at=((p+4)&~3)+4*(h(p)&255);
        return fit(at,4)?{at,v:w(at)}:null;
    };
    const initial=bl(box+700),a=bl(initial+30),other=bl(calc+196),source=lit(a+34,1),curves=lit(a+32,6);
    if(level!==5||level!==give.records?.[0]?.operands?.[1]||
        !eq(wrapper,[0xb570,0x464e,0x4645,0xb460,0xb082])||bl(wrapper+96)!==grant||
        !eq(grant,[0xb5f0,0x4647,0xb480,0xb085])||bl(grant+54)!==create||
        !eq(create,[0xb5f0,0x4647,0xb480,0xb087])||bl(create+66)!==box||
        !eq(box,[0xb5f0,0x4657,0x464e,0x4645,0xb4e0,0xb088])||!eq(box+698,[0x1c38])||
        !eq(initial,[0xb5f0,0x4657,0x464e,0x4645,0xb4e0,0xb081,0x4680,0x210b,0x2200])||
        !eq(initial+22,[0x1c04,0x0424,0x0c24,0x4640])||!eq(initial+34,[0x0600,0x0e00,0x4682])||
        !source||!curves||((source.v|curves.v)&3)||!fit(curves.v,404*6))return null;
    if(includeCalc&&(bl(create+96)!==calc||!eq(calc,[0xb5f0,0x4657,0x464e,0x4645,0xb4e0,0xb090,0x1c05])||
        !eq(calc+190,[0x0400,0x0c07,0x1c28])||!eq(calc+200,[0x0600,0x0e00,0x9000])))return null;
    const groups=[],callers=[];
    for(const [start,owner,root] of [[a,"moves",initial],...(includeCalc?[[other,"calc",calc]]:[])]){
        const get=bl(start+8),st=lit(start+34,1),xp=lit(start+32,6);
        if(!eq(start,[0xb570,0x1c05,0x210b,0x2200])||
            !eq(start+12,[0x1c04,0x0424,0x0c24,0x1c28,0x2119,0x2200])||bl(start+24)!==get||
            !fit(get,2)||!eq(start+28,[0x1c03,0x2201])||st?.v!==source.v||xp?.v!==curves.v||
            !eq(start+36,[0x00e0,0x1b00,0x0080,0x1841,0x7cc8,0x25ca,0x006d,0x4368,0x3004,0x1980,
                0x6800,0x4298,0xd80b,0x1c0c,0x3201,0x2a64,0xdc07,0x0091,0x7ce0,0x4368,0x1809,0x1989,0x6808,
                0x4298,0xd9f4,0x1e50,0x0600,0x0e00,0xbc70,0xbc02,0x4708]))return null;
        const frames=owner==="moves"?[[12,root+34],[48,box+704],[112,create+70],[164,grant+58],[208,wrapper+100]]:
            [[12,root+200],[108,create+100],[160,grant+58],[204,wrapper+100]];
        callers.push({start,owner,frames:frames.map(([o,p])=>[o,p|1]),growths:[start+44,start+72],reads:[start+56,start+80].map(at=>({at,dst:h(at)&7}))});
    }
    const spans=[[initial,156],[calc,700],[box,720],[create,112],[grant,142],[wrapper,124],
        ...callers.map(c=>[c.start,108])];
    const clean=(p,n)=>fit(p,n)&&isProtected(p,n)===false&&!spans.some(([q,m])=>over(p,n,q,m));
    const rows=[];
    for(const species of give.species){
        if(!Number.isInteger(species)||species<1||species>1023||rows.some(x=>x.species===species))return null;
        const e=experience.rows.find(x=>x.species===species),growthAt=source.v+28*species+19;
        if(!e||e.growthAt!==growthAt||!clean(growthAt,1)||over(growthAt,1,curves.v,6*404))return null;
        const growth=b(growthAt),curve=curves.v+404*growth,first=curve+4;
        if(e.growth!==growth||growth>=6||e.at!==curve+4*level||!clean(first,4*(level+1)))return null;
        const thresholds=Array.from({length:level+1},(_,i)=>w(first+4*i));
        if(!thresholds[0]||thresholds[level-1]!==e.value||thresholds.some((x,i)=>x>=0x80000000||i&&x<=thresholds[i-1]))
            return null;
        rows.push({species,growth,growthAt,curve,thresholds,exp:e.value});
    }
    return {kind:"starter-level-reader",rows,callers,base:source.v,curves:curves.v,level,give,
        targets:callers.map(x=>x.start+1)};
}
function source(q){
    const out=["package com.gba2apk.game;","final class NativeStarterLevelReader {",
        "private static boolean word(Game g,int off,int v){return g.copyStackWordAvailable(off)&&g.copyStackWord(off)==v;}",
        "private static boolean frame(Game g,int which){switch(which){"];
    q.callers.forEach((c,i)=>out.push(`case ${i}:return ${c.frames.map(([o,p])=>`word(g,${o},${hex(p)})`).join("&&")};`));
    out.push("default:return false;}}",
        "static int growth(Game g,int w,int phase){int[] r=g.R;int p=(phase==0?r[1]:r[4])+19;",
        `if(frame(g,w)&&r[6]==${hex(q.curves)}){`);
    for(const row of q.rows)out.push(`if(p==${hex(row.growthAt)}&&r[3]==${row.exp}&&(phase==0?r[4]==${row.species}&&r[2]==1:r[1]==4*r[2]&&r[5]==404&&r[2]>=2&&r[2]<=${q.level+1}))return g.readProvedCartByte(p,${row.growth});`);
    out.push("}return g.rb(p);}",
        "static int xp(Game g,int w,int phase){int[] r=g.R;int p=phase==0?r[0]:r[1];",
        `if(frame(g,w)&&r[6]==${hex(q.curves)}&&r[5]==404){`);
    for(const row of q.rows){
        out.push(`if(r[3]==${row.exp}){`,
            `if(phase==0&&r[4]==${row.species}&&r[1]==${hex(row.growthAt-19)}&&r[2]==1&&p==${hex(row.curve+4)})return g.readProvedCartWord(p,${row.thresholds[0]});`,
            `if(phase==1&&r[4]==${hex(row.growthAt-19)}&&r[0]==${404*row.growth}&&p==${hex(row.curve)}+4*r[2])switch(r[2]){`);
        row.thresholds.slice(1).forEach((v,i)=>out.push(`case ${i+2}:return g.readProvedCartWord(p,${v});`));
        out.push("default:break;}}");
    }
    return [...out,"}return g.rw(p);}","}",""].join("\n");
}
function sites(q){
    const out=new Map();
    if(q?.kind!=="starter-level-reader")return out;
    q.callers.forEach((c,i)=>{
        c.growths.forEach((at,j)=>out.set(at,`R[0]=NativeStarterLevelReader.growth(g,${i},${j});`));
        c.reads.forEach(({at,dst},j)=>out.set(at,`R[${dst}]=NativeStarterLevelReader.xp(g,${i},${j});`));
    });
    return out;
}
function emit(dir,q){require("node:fs").writeFileSync(require("node:path").join(dir,"NativeStarterLevelReader.java"),source(q));}
module.exports={discover,source,sites,emit};
