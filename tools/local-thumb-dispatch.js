"use strict";
const fs=require("node:fs"),path=require("node:path");
const ROM=0x08000000,HEX=n=>"0x"+(n>>>0).toString(16);

// Thumb-1 libgcc case ABI: LR points to the table, r0 selects a
// case, and the helper adjusts LR itself before returning with BX.
exports.gccHelper=function(rom,start){
    if(start<0xc0||(start&1)||start+18>rom.length)return null;
    const first=rom.readUInt16LE(start),scale=first===0xb403?1:0;
    const sig=scale?[0xb403,0x4671,0x0849,0x0040,0x0049,0,0x0049,0x448e,0xbc03,0x4770]:
        [0xb402,0x4671,0x0849,0x0049,0,0x0049,0x448e,0xbc02,0x4770];
    const at=4+scale;
    if(start+2*sig.length>rom.length)return null;
    for(let i=0;i<sig.length;i++)if(i!==at&&rom.readUInt16LE(start+2*i)!==sig[i])return null;
    const op=rom.readUInt16LE(start+2*at),signed=scale?0x5e09:0x5609;
    return op===signed||op===(scale?0x5a09:0x5c09)?
        {start:ROM+start,end:ROM+start+2*sig.length,load:ROM+start+2*at,scale,signed:op===signed}:null;
};

exports.gccHelperCall=function(rom,p,helper){
    if(p<0xc4||p+4>rom.length)return null;
    if((rom.readUInt16LE(p)&0xf800)!==0xf000||(rom.readUInt16LE(p+2)&0xf800)!==0xf800)return null;
    const cmp=rom.readUInt16LE(p-4),hi=rom.readUInt16LE(p-2);
    if((cmp&0xff00)!==0x2800||(hi&0xff00)!==0xd800)return null;
    const count=(cmp&255)+1,table=p+4,step=1<<helper.scale,end=table+count*step,
        fallback=p+2+((hi<<24)>>23);
    if(count<2||count>64||end>rom.length||fallback<end||fallback+2>rom.length)return null;
    const targets=[],values=[];
    const helperStart=helper.start-ROM,helperEnd=helper.end-ROM;
    for(let i=0;i<count;i++){
        let v=helper.scale?rom.readUInt16LE(table+2*i):rom.readUInt8(table+i);
        const range=helper.scale?65536:256;
        if(helper.signed&&v>=range/2)v-=range;
        const target=table+2*v;
        if(target<0xc0||target+2>rom.length||
            (target>=p-4&&target<end)||(target>=helperStart&&target<helperEnd))return null;
        values.push(v);targets.push(ROM+target);
    }
    return {link:ROM+table+1,table:ROM+table,targets,values,scale:helper.scale};
};
function relative(rom,p){
    if(p<0xc8||p+8>rom.length)return null;
    const h=at=>rom.readUInt16LE(at),load=h(p),kind=load&0xfe00;
    if(kind!==0x5c00&&kind!==0x5a00)return null;
    const scale=kind===0x5c00?0:1,rd=load&7,base=(load>>>3)&7,
        shift=h(p-4),adr=h(p-2),cmp=h(p-8),hi=h(p-6),sum=h(p+4);
    if(base===rd||((load>>>6)&7)!==rd||(shift&0xffc7)!==((scale<<6)|rd)||
        (adr&0xff00)!==(0xa000|(base<<8))||(cmp&0xff00)!==(0x2800|(((shift>>>3)&7)<<8))||
        (hi&0xff00)!==0xd800||h(p+2)!==(0x0040|(rd<<3)|rd)||
        (sum!==(0x1800|(base<<6)|(rd<<3)|rd)&&sum!==(0x1800|(rd<<6)|(base<<3)|rd))||
        h(p+6)!==(0x4687|(rd<<3)))return null;
    const count=(cmp&255)+1,table=((p+2)&~3)+(adr&255)*4,next=p+8,
        fallback=p-2+((hi<<24)>>23),end=table+(count<<scale);
    if(count<2||count>64||table<next||table-((next+3)&~3)>8||
        end+2>rom.length||fallback<end||fallback+2>rom.length)return null;
    for(let at=next;at<table;at+=2)if(h(at)!==0&&h(at)!==0x46c0)return null;
    const targets=[],values=[];
    for(let at=table;at<end;at+=1<<scale){
        const offset=scale?h(at):rom.readUInt8(at),target=table+2*offset;
        if(target<end||target+2>rom.length||target-end>0x8000)return null;
        targets.push(ROM+target);values.push(offset);
    }
    return {rd,table:ROM+table,targets,values,scale,movOffset:6,fallback:ROM+fallback};
}

exports.inspect=function(rom,p){
    if(p<0xc6||(p&1)||p+4>rom.length)return null;
    const h=at=>rom.readUInt16LE(at),w=at=>rom.readUInt32LE(at);
    if((h(p)&0xf800)===0x5800)return relative(rom,p);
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

exports.emit=function(dir,plans,helpers=[]){
    const out=["package com.gba2apk.game;","final class NativeLocalThumbDispatch {"];
    plans.forEach((p,i)=>{
        const shift=p.values?p.scale:2,mask=(1<<shift)-1;
        out.push(`static void target${i}(Game g){int delta=g.R[${p.rd}]${p.values?"":"-"+HEX(p.table)};`,
            `if(delta<0${mask?`||(delta&${mask})!=0`:""}||delta>=${p.targets.length<<shift}){`,
            'g.unsupported("selector fuera de la tabla de destinos Thumb");return;}',
            `switch(delta>>>${shift}){`);
        (p.values||p.targets).forEach((target,n)=>out.push(`case ${n}:g.R[${p.rd}]=${HEX(target)};return;`));
        out.push('default:throw new AssertionError("selector Thumb");}}');
    });
    helpers.forEach((h,i)=>{
        out.push(`static void helper${i}(Game g){switch(g.R[14]){`);
        for(const c of h.calls.values()){
            out.push(`case ${HEX(c.link)}:if(g.R[1]==${HEX(c.table)})switch(g.R[0]){`);
            c.values.forEach((v,n)=>out.push(`case ${n<<c.scale}:g.R[1]=${v};return;`));
            out.push("default:break;}break;");
        }
        out.push('default:break;}g.unsupported("selector fuera del helper de destinos Thumb");}');
    });
    out.push("}");
    fs.writeFileSync(path.join(dir,"NativeLocalThumbDispatch.java"),out.join("\n")+"\n",{flag:"wx"});
};
