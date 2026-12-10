"use strict";
const fs=require("fs"),path=require("path"),ROM=0x08000000,hex=n=>"0x"+(n>>>0).toString(16);
const growth=require("./starter-species-growth");
const overlap=(a,n,b,m)=>a<b+m&&b<a+n;
function prove(rom,give,phase,isProtected=()=>false){
    if(!["friendship","ability"].includes(phase))return null;
    const prior=growth.prove(rom,give,isProtected);
    if(!prior)return null;
    const {box}=give.native;
    const fit=(p,n)=>Number.isInteger(p)&&p>=ROM+0xc0&&p<=ROM+rom.length-n;
    const b=p=>rom.readUInt8(p-ROM),h=p=>rom.readUInt16LE(p-ROM),w=p=>rom.readUInt32LE(p-ROM);
    const eq=(p,a)=>!(p&1)&&fit(p,2*a.length)&&a.every((v,i)=>v===null||h(p+2*i)===v);
    const bl=p=>fit(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    const lit=(p,r)=>{
        if(!fit(p,2)||(h(p)&0xff00)!==(0x4800|r<<8))return null;
        const at=((p+4)&~3)+4*(h(p)&255);
        return fit(at,4)?{at,v:w(at)}:null;
    };
    const setter=bl(box+0x162),rows=prior.rows.map(({id,row})=>({id,row,v:b(row+(phase==="friendship"?18:23))}));
    if(phase==="friendship"){
        const jump=lit(setter+0x8a,1),slot=jump&&jump.v+4*0x20;
        if(!jump||(jump.v&3)||jump.v!==setter+0x98||!fit(jump.v,81*4)||
            !eq(setter,[0xb5f0,0x4657,0x464e,0x4645,0xb4e0,0x1c07,0x468a,0x1c14])||
            !eq(setter+0x80,[0x4650,0x2850,0xd900,0xe2c0,0x0080,null,0x1840,0x6800,0x4687]))return null;
        const site=w(slot);
        if(!eq(site,[0x7820,0x4641,0x7248,0xe190])||
            rows.some(q=>[[setter,0x98],[jump.v,81*4],[site,8]].some(([a,n])=>overlap(q.row,28,a,n))))return null;
        return {phase,site,rows,links:[(box+0x166)|1,...prior.links]};
    }
    const base=lit(box+0x294,2),growthBase=lit(box+0x124,4);
    if(!base||base.v!==growthBase?.v||
        !eq(box+0x296,[0x466b,0x89d9,0x00c8,0x1a40,0x0080,0x1880,0x7dc0,0x2800,0xd008,0x9805,
            0x2101,0x4008,0x9006,0x1c38,0x212e,0x464a])||
        bl(box+0x2b6)!==setter||rows.some(q=>overlap(q.row,28,base.at,4)))return null;
    return {phase,site:box+0x2a2,rows,links:prior.links};
}
function prepare(rom,gives,phase,isProtected=()=>false){
    const plans=[],sites=new Map();
    if(!Array.isArray(gives)||gives.length>16)return {plans,sites};
    for(const g of gives){
        const p=prove(rom,g,phase,isProtected);if(!p)continue;
        if(sites.has(p.site)){
            if(plans.some(x=>JSON.stringify(x)===JSON.stringify(p)))continue;
            return {plans:[],sites:new Map()};
        }
        const address=phase==="friendship"?"R[4]":"R[0]+23";
        sites.set(p.site,`R[0]=NativeStarterSpeciesTail.read${plans.push(p)-1}(g,${address});`);
    }
    return {plans,sites};
}
function emit(dir,plans){
    if(!plans.length)return;
    const out=["package com.gba2apk.game;","final class NativeStarterSpeciesTail {",
        "private static boolean word(Game g,int at,int v){return g.copyStackWordAvailable(at)&&g.copyStackWord(at)==v;}"];
    for(const [i,p] of plans.entries()){
        const f=p.phase==="friendship",max=f?"40":"60",off=f?18:23;
        const stack=(f?[28,92,144,188]:[60,112,156]).map((at,j)=>`word(g,${at},${hex(p.links[j])})`).join("&&");
        out.push(`static int read${i}(Game g,int a){int[] r=g.R;int sp=r[13];`,
            `if((sp&3)==0&&(sp>=0x02000000&&sp<=0x0203ff${max}||sp>=0x03000000&&sp<=0x03007f${max})`,
            `&&${stack}${f?"&&r[10]==0x20&&g.copyStackWordAvailable(44)":""}){`,
            `switch(${f?"g.copyStackWord(44)>>>16":"r[1]"}){`,
            ...p.rows.map(q=>`case ${q.id}:if(a==${hex(q.row+off)})return g.readProvedCartByte(a,${q.v});break;`),
            "}}return g.rb(a);}");
    }
    out.push("}");
    fs.writeFileSync(path.join(dir,"NativeStarterSpeciesTail.java"),out.join("\n")+"\n",{flag:"wx"});
}
module.exports={prove,prepare,emit};
