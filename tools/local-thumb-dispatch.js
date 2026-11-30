"use strict";
const fs=require("node:fs"),path=require("node:path");
const ROM=0x08000000,HEX=n=>"0x"+(n>>>0).toString(16);

exports.inspect=function(rom,p){
    if(p<0xc6||(p&1)||p+4>rom.length)return null;
    const h=at=>rom.readUInt16LE(at),w=at=>rom.readUInt32LE(at);
    const shift=h(p-6),literal=h(p-4),sum=h(p-2),rd=shift&7;
    if((shift&0xffc0)!==0x0080||(literal&0xf800)!==0x4800)return null;
    const base=(literal>>>8)&7;
    if(base===rd||
       (sum!==(0x1800|(base<<6)|(rd<<3)|rd)&&sum!==(0x1800|(rd<<6)|(base<<3)|rd))||
       h(p)!==(0x6800|(rd<<3)|rd)||h(p+2)!==(0x4687|(rd<<3)))return null;
    const pool=(p&~3)+4*(literal&255),next=p+4;
    if(pool<next||pool-((next+3)&~3)>8||pool+12>rom.length)return null;
    for(let at=next;at<pool;at+=2)if(h(at)!==0&&h(at)!==0x46c0)return null;
    const table=pool+4;
    if(w(pool)!==ROM+table)return null;
    const first=w(table)-ROM,n=(first-table)/4;
    if(!Number.isInteger(n)||n<2||n>64||first+2>rom.length)return null;
    const targets=[];
    for(let at=table;at<first;at+=4){
        const target=w(at)-ROM;
        if(target<first||(target&1)||target+2>rom.length||target-first>0x8000)return null;
        targets.push(ROM+target);
    }
    return {rd,table:ROM+table,targets};
};

exports.emit=function(dir,plans){
    const out=["package com.gba2apk.game;","final class NativeLocalThumbDispatch {"];
    plans.forEach((p,i)=>{
        out.push(`static void target${i}(Game g){int delta=g.R[${p.rd}]-${HEX(p.table)};`,
            `if(delta<0||(delta&3)!=0||delta>=${4*p.targets.length}){`,
            'g.unsupported("selector fuera de la tabla de destinos Thumb");return;}',
            'switch(delta>>>2){');
        p.targets.forEach((target,n)=>out.push(`case ${n}:g.R[${p.rd}]=${HEX(target)};return;`));
        out.push('default:throw new AssertionError("selector Thumb");}}');
    });
    out.push("}");
    fs.writeFileSync(path.join(dir,"NativeLocalThumbDispatch.java"),out.join("\n")+"\n",{flag:"wx"});
};
