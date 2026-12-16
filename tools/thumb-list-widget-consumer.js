"use strict";

const {prove}=require("./thumb-list-widget-publication");

// Structural compatibility only. A caller still needs entry reachability and
// an independent lifetime/alias proof for the designated node at that entry.
// Nothing in this module emits Java, seeds blocks, or authorizes dispatch.
function inspectConsumer(rom, producer, start, end, nodeRegister){
    const publication=prove(rom,producer);
    if(!publication||![start,end,nodeRegister].every(Number.isInteger)||
        start<0xc0||end>rom.length||end<=start||end-start>24||
        ((start|end)&1)||nodeRegister<0||nodeRegister>7||
        start<producer+38&&end>producer-12)return null;
    const node=Symbol("typed node"),payload=Symbol("widget"),
        table=Symbol("address point"),method=Symbol("slot");
    const r=Array(13).fill(null);
    r[nodeRegister]=node;
    let reads=[];
    for(let p=start;p<end;p+=2){
        const op=rom.readUInt16LE(p),d=op&7,n=(op>>3)&7;
        if((op&0xffc0)===0){
            r[d]=r[n];
        }else if((op&0xff00)===0x4600){
            const to=d|((op>>4)&8),from=(op>>3)&15;
            if(to>=13||from>=13)return null;
            r[to]=r[from];
        }else if((op&0xf800)===0x6800){
            const offset=((op>>6)&31)*4,base=r[n];
            const found=base===node&&offset===publication.nodePayloadOffset?payload:
                base===payload&&offset===0?table:base===table&&offset===24?method:null;
            if(!found||reads.length>=3)return null;
            r[d]=found;
            reads.push(p);
        }else if((op&0xf800)===0xf000){
            if(p+4!==end||reads.length!==3||r[0]!==payload)return null;
            const lo=rom.readUInt16LE(p+2);
            if((lo&0xf800)!==0xf800)return null;
            const veneer=p+4+((op<<21)>>9)+2*(lo&2047);
            if(veneer<0xc0||veneer+2>rom.length||veneer>=start&&veneer<end)return null;
            const bx=rom.readUInt16LE(veneer),target=(bx>>3)&15;
            if((bx&0xff87)!==0x4700||target>=13||r[target]!==method)return null;
            return {producer,start,nodeRegister,loads:reads,call:p,veneer,...publication};
        }else return null; // branches, writes, calls, and unknown load bases reject.
    }
    return null;
}

module.exports={inspectConsumer};
