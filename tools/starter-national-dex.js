"use strict";
const fs=require("fs"),path=require("path"),ROM=0x08000000,hex=n=>"0x"+(n>>>0).toString(16);
const overlap=(a,n,b,m)=>a<b+m&&b<a+n;
function prove(rom,p,isProtected=()=>false){
    if(p?.kind!=="starter-give-native"||p.records?.length!==1||
        p.records[0].kind!=="give-native-party-creature"||p.records[0].offset!==p.offset||!p.native||
        !Array.isArray(p.species)||p.species.length!==3||new Set(p.species).size!==3||typeof isProtected!=="function")return null;
    const fit=(p,n)=>Number.isInteger(p)&&p>=ROM+0xc0&&n>0&&p<=ROM+rom.length-n;
    const h=p=>rom.readUInt16LE(p-ROM),w=p=>rom.readUInt32LE(p-ROM);
    const eq=(p,a)=>!(p&1)&&fit(p,2*a.length)&&a.every((v,i)=>v===null||h(p+2*i)===v);
    const bl=p=>fit(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    const lit=(p,r)=>{
        if(!fit(p,2)||(h(p)&0xff00)!==(0x4800|r<<8))return null;
        const at=((p+4)&~3)+4*(h(p)&255);
        return fit(at,4)?{at,v:w(at)}:null;
    };
    const {base,end,offset,native:{give,party,dex,flagDex}}=p,r=p.records[0],script=r.target-1;
    if(!fit(base,end-base)||(base&3)||(end&3)||end-base<128||end-base>1024||!fit(offset,15)||
        r.opcode!==rom.readUInt8(offset-ROM)||base+4*r.opcode>=end||w(base+4*r.opcode)!==r.target||!(r.target&1)||
        bl(script+96)!==give||bl(give+80)!==party||bl(give+90)!==dex||bl(give+110)!==flagDex||
        bl(give+118)!==flagDex||!eq(give,[0xb5f0,0x4647,0xb480,0xb085,0x1c06,0x1c0c,0x1c15,0x0436,0x0c36])||
        !eq(give+84,[0x0600,0x0e04,0x1c30])||
        !eq(give+94,[0x0400,0x0c05,0x2c01,0xdc09,0x2c00,0xdb07,0x1c28,0x2102])||
        !eq(give+114,[0x1c28,0x2103])||
        !eq(flagDex,[0xb500,0x0400,0x0c00,0x0609,0x0e09,0x2200,null,null,0x0600,0x1600,0xbc02,0x4708]))return null;
    const flags=bl(flagDex+12);
    if(!eq(flags,[0xb5f0,0x0400,0x0c03,0x0609,0x0e0d,0x1c2f,0x0612,0x2a00,0xd003,0x1c18])||
        bl(flags+20)!==dex||!eq(flags+24,[0x1c03,0x1e58,0x0400,0x0c03,0x0cc0,0x0600,0x0e04,0x2007,0x4003])||
        !eq(flags+68,[0x2f02,0xd037,0x2f03,0xd051]))return null;
    const matcher=[0xb500,0x0400,0x0c01,0x2900,0xd008,null,0x3901,0x0049,0x1809,0x8808,0xe003],
        prev=dex+36,next=dex+72,reverse=dex-0x98;
    if(![prev,dex,next].every(q=>eq(q,matcher)&&eq(q+28,[0x2000,0xbc02,0x4708])))return null;
    const before=lit(prev+10,0),table=lit(dex+10,0),after=lit(next+10,0);
    if(!before||!table||!after||(table.v&1)||table.v-before.v!==after.v-table.v)return null;
    const bytes=after.v-table.v;
    if(bytes<16||bytes>2048||(bytes&1)||!fit(before.v,bytes*3))return null;
    const count=bytes/2,inverseTable=lit(reverse+12,3),inverseEnd=lit(reverse+44,0);
    if(inverseTable?.v!==table.v||inverseEnd?.v!==count||((h(reverse+20)&255)*2+1)!==count||
        !eq(reverse,[0xb510,0x0400,0x0c02,0x2a00,0xd01c,0x2100,null,0x8818,0x4290,0xd00b,0x24cd,0x0064,
            0x1c48,0x0400,0x0c01,0x42a1,0xd804,0x0048,0x18c0,0x8800,0x4290,0xd1f5,null,0x4281,0xd008]))return null;
    // The inverse walks the same table and returns the first unique match;
    // an alias would make a semantic species witness ambiguous.
    if(!p.species.every(s=>Number.isInteger(s)&&s>=1&&s<=count))return null;
    const rows=[];
    for(const id of p.species){
        const at=table.v+2*(id-1),index=h(at);
        if(!index||index>count||isProtected(at,2)!==false||
            [[base,end-base],[offset,15],[script,124],[give,142],[party,114],[reverse,0x98],[dex,108],[flagDex,24],[flags,0x108],
                ...[before,table,after].map(q=>[q.at,4])].some(([a,n])=>overlap(a,n,at,2)))return null;
        let matches=0;
        for(let j=0;j<count;j++)if(h(table.v+2*j)===index)matches++;
        if(matches!==1)return null;
        rows.push({id,at,index});
    }
    return {site:dex+18,table:table.v,count,rows,links:[(give+94)|1,(script+100)|1]};
}
function prepare(rom,receipts,isProtected=()=>false){
    const plans=[],sites=new Map();
    if(!Array.isArray(receipts)||receipts.length>16)return {plans,sites};
    for(const r of receipts){
        const p=prove(rom,r,isProtected);if(!p)continue;
        if(sites.has(p.site)){
            if(plans.some(x=>JSON.stringify(x)===JSON.stringify(p)))continue;
            return {plans:[],sites:new Map()};
        }
        sites.set(p.site,`R[0]=NativeStarterNationalDex.read${plans.push(p)-1}(g,R[1]);`);
    }
    return {plans,sites};
}
function emit(dir,plans){
    if(!plans.length)return;
    const out=["package com.gba2apk.game;","final class NativeStarterNationalDex {",
        "private static boolean word(Game g,int at,int v){return g.copyStackWordAvailable(at)&&g.copyStackWord(at)==v;}"];
    for(const [i,p] of plans.entries()){
        out.push(`static int read${i}(Game g,int a){int[] r=g.R;int sp=r[13];`,
            `if(r[0]==${hex(p.table)}&&(r[4]==0||r[4]==1)&&(sp&3)==0&&(sp>=0x02000000&&sp<=0x0203ffd0||sp>=0x03000000&&sp<=0x03007fd0)`,
            `&&word(g,0,${hex(p.links[0])})&&word(g,44,${hex(p.links[1])})){`,
            "switch(r[6]){",...p.rows.map(q=>`case ${q.id}:if(a==${hex(q.at)})return g.readProvedCartHalf(a,${q.index});break;`),
            "}}return g.ldrh(a);}");
    }
    out.push("}");
    fs.writeFileSync(path.join(dir,"NativeStarterNationalDex.java"),out.join("\n")+"\n",{flag:"wx"});
}
module.exports={prove,prepare,emit};
