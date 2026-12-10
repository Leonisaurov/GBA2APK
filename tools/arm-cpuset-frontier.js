"use strict";

// Verify only a potential ordinary continuation. Never run, fold or replace
// SVC, CpuSet memory effects, observer callbacks or architectural flags.
module.exports=function prove(block,edge,read,erasedTail){
    const tag=edge.biosContinuation,base=0x08000000;
    if(!tag||block.key&3||edge.thumb||tag.from!==block.key||edge.addr!==tag.site+4||
        block.continuation?.addr!==edge.addr||block.continuation.returns!==false)return null;
    const start=block.key,end=tag.site;
    if(start<base+0xc0||(end&3)||end-start<8||end-start>128||end+8>base+erasedTail)return null;
    const sites=block.lines.map(l=>/^\s*\/\* 0x([\da-f]+):/i.exec(l)).filter(Boolean)
        .map(m=>parseInt(m[1],16));
    if(sites.length!==(end-start)/4+1||sites.some((k,i)=>k!==start+4*i))return null;
    if(read(end-base)!==0x1f0b0000||read(end-base-4)!==0xe3500000)return null; // CMP R0,#0; SVCNE CpuSet
    const v=new Array(4),stores=new Set();
    const ram=(a,n)=>Number.isInteger(a)&&!(a&3)&&a>=0x02000000&&a+n<=0x02040000;
    function imm(op){
        const rot=2*((op>>>8)&15),x=op&255;
        return ((x>>>rot)|(x<<(32-rot)))>>>0;
    }
    for(let pc=start;pc<end-4;pc+=4){
        const op=read(pc-base),rd=op>>>12&15,rn=op>>>16&15;
        if(rd>=4)return null;
        if((op&0xffff0000)>>>0===0xe3a00000){
            v[rd]=imm(op);continue;
        }
        if((op&0xfff00000)>>>0===0xe3800000&&rn===rd&&v[rd]!==undefined){
            v[rd]=(v[rd]|imm(op))>>>0;continue;
        }
        if((op&0xfff00000)>>>0===0xe5800000&&rn<4&&v[rn]!==undefined&&v[rd]!==undefined){
            const a=v[rn]+(op&4095);
            if(!ram(a,4))return null;
            stores.add(a);continue;
        }
        return null;
    }
    const [source,dest,ctrl]=v;
    if(source===0)return {kind:"cpuset-predicate-false",site:end};
    if(source===undefined||dest===undefined||ctrl===undefined||
        (ctrl&0xffe00000)!==0x04000000)return null;
    const words=ctrl&0x1fffff,bytes=words*4;
    if(words<1||words>16||!ram(source,bytes)||!ram(dest,bytes)||source<dest+bytes&&dest<source+bytes)
        return null;
    for(let i=0;i<bytes;i+=4)if(!stores.has(source+i))return null;
    return {kind:"cpuset-materialized-ewram-word-copy",site:end,words};
};
