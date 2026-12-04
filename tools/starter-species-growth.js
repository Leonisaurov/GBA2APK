"use strict";
const fs=require("fs"),path=require("path"),ROM=0x08000000,hex=n=>"0x"+(n>>>0).toString(16);
const overlap=(a,n,b,m)=>a<b+m&&b<a+n;
function prove(rom,give,isProtected=()=>false){
    if(give?.kind!=="starter-give-native"||give.records?.length!==1||
        give.records[0].kind!=="give-native-party-creature"||give.records[0].offset!==give.offset||
        !Array.isArray(give.species)||give.species.length!==3||new Set(give.species).size!==3||
        !give.species.every(s=>Number.isInteger(s)&&s>=1&&s<=1023)||typeof isProtected!=="function")return null;
    const fit=(p,n)=>Number.isInteger(p)&&p>=ROM+0xc0&&p<=ROM+rom.length-n;
    const h=p=>rom.readUInt16LE(p-ROM),w=p=>rom.readUInt32LE(p-ROM),b=p=>rom.readUInt8(p-ROM);
    const eq=(p,a)=>!(p&1)&&fit(p,2*a.length)&&a.every((v,i)=>v===null||h(p+2*i)===v);
    const bl=p=>fit(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    const lit=(p,r)=>{
        if(!fit(p,2)||(h(p)&0xff00)!==(0x4800|r<<8))return null;
        const at=((p+4)&~3)+4*(h(p)&255);
        return fit(at,4)?{at,v:w(at)}:null;
    };
    const {base,end,offset}=give,record=give.records[0],tag=record.target,n=give.native;
    if(!fit(base,end-base)||(base&3)||(end&3)||end-base<128||end-base>1024||!fit(offset,15)||
        record.opcode!==b(offset)||base+4*record.opcode>=end||w(base+4*record.opcode)!==tag||!(tag&1)||
        !n||bl(tag-1+96)!==n.give||bl(n.give+54)!==n.create||bl(n.create+66)!==n.box||
        b(offset+3)!==5||record.operands?.[0]!==h(offset+1))return null;
    const {box,create}=n;
    const info=lit(box+0x124,4),exp=lit(box+0x142,1);
    const store=bl(box+0x14c),setParty=bl(create+76);
    if(!info||!exp||(info.v&3)||(exp.v&3)||!fit(info.v,28)||!fit(exp.v,6*404)||
        !eq(box,[0xb5f0,0x4657,0x464e,0x4645,0xb4e0,0xb088,0x1c07,0x9c10,0x9812,0x250e,0x446d,0x8029,
            0xae04,0x7032,0x466d,0x3511,0x702b])||
        !eq(n.give,[0xb5f0,0x4647,0xb480,0xb085])||
        !eq(create,[0xb5f0,0x4647,0xb480,0xb087])||
        !eq(create+70,[0x4640,0x2138,0xaa04])||
        !eq(box+0x126,[0x466a,0x89d1,0x00c8,0x1a40,0x0080,0x1900,0x7cc1,0x20ca,0x0040,0x1c0a,0x4342,
            0x466b,0x7c18,0x0080,null,0x1840,0x1812,0x1c38,0x2119])||
        !eq(box+0x150,[0x4669,0x89c8,0x00c2,0x1a12,0x0092,0x3412,0x1912,0x1c38,0x2120])||
        bl(box+0x162)!==store||!fit(store,2)||!fit(setParty,2))return null;
    const protectedSpans=[[base,end-base],[offset,15],[tag-1,124],[n.give,142],[create,112],[box,0x2d8],
        [info.at,4],[exp.at,4],[exp.v,6*404]];
    const rows=[];
    for(const id of give.species){
        const at=info.v+28*id;
        if(!fit(at,28)||isProtected(at,28)!==false||protectedSpans.some(([p,n])=>overlap(p,n,at,28)))return null;
        const growth=b(at+19);
        if(growth>5||[0,1,2,3,4,5].some(i=>b(at+i)===0))return null;
        rows.push({id,row:at,growth});
    }
    return {site:box+0x132,rows,links:[(create+70)|1,(n.give+58)|1,(tag-1+100)|1]};
}
function prepare(rom,gives,isProtected=()=>false){
    const plans=[],sites=new Map();
    if(!Array.isArray(gives)||gives.length>16)return {plans,sites};
    for(const g of gives){
        const p=prove(rom,g,isProtected);if(!p)continue;
        if(sites.has(p.site)){
            if(plans.some(x=>JSON.stringify(x)===JSON.stringify(p)))continue;
            return {plans:[],sites:new Map()};
        }
        sites.set(p.site,`R[1]=NativeStarterSpeciesGrowth.read${plans.push(p)-1}(g,R[0]);`);
    }
    return {plans,sites};
}
function emit(dir,plans){
    if(!plans.length)return;
    const out=["package com.gba2apk.game;","final class NativeStarterSpeciesGrowth {",
        "private static boolean word(Game g,int at,int v){return g.copyStackWordAvailable(at)&&g.copyStackWord(at)==v;}"];
    for(const [i,p] of plans.entries()){
        const [fromCreate,fromGive,fromWrapper]=p.links.map(hex);
        out.push(`static int read${i}(Game g,int row){int[] r=g.R;int sp=r[13],id=r[1];`,
            "if((sp&3)==0&&(sp>=0x02000000&&sp<=0x0203ff60||sp>=0x03000000&&sp<=0x03007f60)",
            `&&word(g,60,${fromCreate})&&word(g,112,${fromGive})&&word(g,156,${fromWrapper})){`,
            "switch(id){",
            ...p.rows.map(q=>`case ${q.id}:if(row==${hex(q.row)})return g.readProvedCartByte(row+19,${q.growth});break;`),
            "}}return g.rb(row+19);}");
    }
    out.push("}");
    fs.writeFileSync(path.join(dir,"NativeStarterSpeciesGrowth.java"),out.join("\n")+"\n",{flag:"wx"});
}
module.exports={prove,prepare,emit};
