"use strict";
const fs=require("node:fs"),path=require("node:path");
const ROM=0x08000000,HEX=n=>"0x"+(n>>>0).toString(16);

exports.inspect=function(rom,p){
    if(p<0xc6||(p&1)||p+4>rom.length)return null;
    const h=at=>rom.readUInt16LE(at),w=at=>rom.readUInt32LE(at);
    const shift=h(p-6),literal=h(p-4),sum=h(p-2),rd=shift&7;
    const form=literal&0xf800,adr=form===0xa000;
    if((shift&0xffc0)!==0x0080||(form!==0x4800&&!adr))return null;
    const base=(literal>>>8)&7;
    if(base===rd||
       (sum!==(0x1800|(base<<6)|(rd<<3)|rd)&&sum!==(0x1800|(rd<<6)|(base<<3)|rd))||
       h(p)!==(0x6800|(rd<<3)|rd)||h(p+2)!==(0x4687|(rd<<3)))return null;
    const pool=(p&~3)+4*(literal&255),next=p+4;
    if(pool<next||pool-((next+3)&~3)>8||pool+(adr?8:12)>rom.length)return null;
    for(let at=next;at<pool;at+=2)if(h(at)!==0&&h(at)!==0x46c0)return null;
    const table=pool+(adr?0:4),selector=(shift>>>3)&7;
    if(!adr&&w(pool)!==ROM+table)return null;
    let n=(w(table)-ROM-table)/4,fallback=null;
    if(p>=0xca&&(h(p-8)&0xff00)===0xd800){
        const cmp=h(p-10),branch=h(p-8);
        if((cmp&0xff00)===(0x2800|(selector<<8))){
            n=(cmp&255)+1;
            fallback=p-4+((branch<<24)>>23);
        }
    }
    const end=table+4*n;
    if(!Number.isInteger(n)||n<2||n>64||end+2>rom.length)return null;
    if(fallback!==null&&(fallback<end||fallback+2>rom.length||fallback-end>0x8000))return null;
    const targets=[];
    for(let at=table;at<end;at+=4){
        const target=w(at)-ROM;
        if(target<end||(target&1)||target+2>rom.length||target-end>0x8000)return null;
        targets.push(ROM+target);
    }
    return {rd,table:ROM+table,targets,fallback:fallback===null?null:ROM+fallback};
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
