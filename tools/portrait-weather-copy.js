"use strict";
const fs=require("fs"),path=require("path"),ROM=0x08000000,hex=n=>"0x"+(n>>>0).toString(16);
const over=(a,n,b,m)=>a<b+m&&b<a+n;
const ew=(p,n)=>Number.isInteger(p)&&p>=0x02000000&&p<=0x02040000-n;
function prove(rom,p,isProtected=()=>false){
    const {box,show,rows}=p??{};
    if(!Array.isArray(rows)||!rows.length||rows.length>16||rows.some(r=>!r.palette||!Number.isInteger(r.id)||
        r.id<1||r.id>255||r.palette.tag!==r.id)||typeof isProtected!=="function")return null;
    const fit=(p,n)=>Number.isInteger(p)&&p>=ROM+0xc0&&p<=ROM+rom.length-n;
    const h=p=>rom.readUInt16LE(p-ROM),w=p=>rom.readUInt32LE(p-ROM),b=p=>rom.readUInt8(p-ROM);
    const eq=(p,a)=>!(p&1)&&fit(p,2*a.length)&&a.every((v,i)=>h(p+2*i)===v);
    const bl=p=>fit(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    const lit=(p,r)=>{
        if(!fit(p,2)||(h(p)&0xff00)!==(0x4800|r<<8))return null;
        const at=((p+4)&~3)+4*(h(p)&255);
        return fit(at,4)?{at,v:w(at)}:null;
    };
    const link=p=>(p+4)|1;
    if(bl(show+80)!==box||p.links?.box!==link(show+80)||
        !eq(show+60,[0x04f9,0x20a0,0x0380,0x1809,0x1409,0x04f2,0x1812,0x1412,0x4640,0x2300])||
        !eq(box,[0xb530,0xb084])||!eq(box+48,[0x0400,0x0c05,0x88a0])||
        !fit(bl(box+54),2)||!eq(box+58,[0x3010,0x0600,0x0e00])||!eq(box+90,[0xb004,0xbc30,0xbc02,0x4708]))return null;
    const weather=bl(box+64),swi=bl(weather+16),source=lit(weather+8,0),dest=lit(weather+10,5),
        state=lit(weather+26,0),resetState=lit(weather+48,1),resetSource=lit(weather+50,0);
    if(!source||!dest||!state||!resetState||!resetSource||!fit(source.v,32)||(source.v&3)||
        !ew(dest.v,32)||(dest.v&3)||!ew(state.v,4)||(state.v&3)||over(dest.v,32,state.v,4)||
        resetState.v!==state.v||resetSource.v!==source.v||
        !eq(weather,[0xb530,0x1c04,0x0624,0x0e24])||!eq(weather+12,[0x1c29,0x2210])||
        !eq(swi,[0xdf0b,0x4770])||!eq(weather+20,[0x1964,0x2000,0x7020])||
        !eq(weather+28,[0x6005,0xbc30,0xbc01,0x4700])||!eq(weather+52,[0x6008,0x4770]))return null;
    const kinds=Array.from({length:32},(_,j)=>b(source.v+j));
    if(new Set(kinds).size<2||kinds.some(v=>v>2)||isProtected(source.v,32)!==false||
        [[box,98],[show,194],[weather,56],[swi,4],...[source,dest,state,resetState,resetSource].map(x=>[x.at,4]),
            ...rows.flatMap(r=>[r.palette,r.graphics].filter(Boolean).flatMap(a=>[[a.descriptor,8],[a.source,a.bytes]]))]
            .some(([a,n])=>over(source.v,32,a,n)))return null;
    return {site:swi,source:source.v,dest:dest.v,link:link(weather+16),fromBox:link(box+64),fromShow:link(show+80),
        tags:[...new Set(rows.map(r=>r.id))],halfwords:Array.from({length:16},(_,i)=>h(source.v+2*i))};
}
function prepare(rom,portraitPlans,isProtected=()=>false){
    const plans=[],swis=new Map();
    if(!Array.isArray(portraitPlans)||portraitPlans.length>16)return {plans,swis};
    for(const p of portraitPlans){
        const q=prove(rom,p,isProtected);if(!q)continue;
        if(plans.some(x=>x.site===q.site&&x.fromBox===q.fromBox&&x.fromShow===q.fromShow))
            return {plans:[],swis:new Map()};
        const i=plans.push(q)-1,prev=swis.get(q.site);
        swis.set(q.site,`${prev?prev+"||":""}NativePortraitWeatherCopy.copy${i}(g)`);
    }
    return {plans,swis};
}
function emit(dir,plans){
    if(!plans.length)return;
    const out=["package com.gba2apk.game;","final class NativePortraitWeatherCopy {",
        "private static boolean word(Game g,int at,int v){return g.copyStackWordAvailable(at)&&g.copyStackWord(at)==v;}"];
    for(const [i,p] of plans.entries()){
        out.push(`private static final int[] MAP${i}={${p.halfwords.map(hex).join(",")}};`,
            `static boolean copy${i}(Game g){int[] r=g.R;int s=r[0],d=r[1],sp=r[13];`,
            `if(r[14]!=${hex(p.link)}||s!=${hex(p.source)}||d!=${hex(p.dest)}||r[5]!=d||r[2]!=16||r[4]<16||r[4]>=32)return false;`,
            "if((sp&3)!=0||!(sp>=0x02000000&&sp<=0x0203ffd8||sp>=0x03000000&&sp<=0x03007fd8))return false;",
            `if(!word(g,8,${hex(p.fromBox)})||!word(g,36,${hex(p.fromShow)})||!g.copyStackWordAvailable(24))return false;`,
            `int tag=g.copyStackWord(24);if(${p.tags.map(v=>"tag!="+v).join("&&")})return false;`,
            `for(int j=0;j<16;j++)g.wh(d+2*j,g.readProvedCartHalf(s+2*j,MAP${i}[j]));`,
            "return true;}");
    }
    out.push("}");
    fs.writeFileSync(path.join(dir,"NativePortraitWeatherCopy.java"),out.join("\n")+"\n",{flag:"wx"});
}
module.exports={prove,prepare,emit};
