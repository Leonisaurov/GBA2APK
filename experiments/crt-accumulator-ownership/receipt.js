"use strict";
const ROM=0x08000000;
// Structural witness only. No reads of the initializer word, emitted data,
// runtime substitution or claim that every incoming edge is known.
module.exports=function receipt(b,{site,blockKey,emittedKeys,rows}){
    const start=site-ROM,owner=(blockKey&~1)-ROM;
    if(!(blockKey&1)||!emittedKeys.has(blockKey)||start<0xc0||(start&1)||
        (owner!==start&&owner!==start-2)||start+8>b.length)return null;
    const h=i=>b.readUInt16LE(i),w=i=>b.readUInt32LE(i),over=(x,n,y,m)=>x<y+m&&y<x+n;
    // No separate translated entry into the actual dataflow corridor, in
    // either ISA. This is a statement about this emitted graph only.
    for(let pc=start;pc<start+8;pc+=2){
        if(pc!==owner&&emittedKeys.has((ROM+pc)|1))return null;
        if(emittedKeys.has((ROM+pc)&~3))return null;
    }
    const literal=h(start),read=h(start+2),add=h(start+4),store=h(start+6);
    if((literal&0xf800)!==0x4800||(read&0xf800)!==0x6800||
       (add&0xff00)!==0x4400||(store&0xf800)!==0x6000)return null;
    const addressReg=literal>>>8&7,valueReg=read&7;
    const addReg=(add&7)|(add>>>4&8),increment=(add>>>3)&15;
    if(addressReg===valueReg||addReg!==valueReg||increment<8||increment>12||
       (read>>>3&7)!==addressReg||(store>>>3&7)!==addressReg||(store&7)!==valueReg||
       (read>>>6&31)!==(store>>>6&31))return null;
    if(owner!==start){
        const mov=h(owner);
        if((mov&0xff00)!==0x4600||((mov&7)|(mov>>>4&8))!==increment||
            ((mov>>>3)&15)>=13)return null;
    }
    const pool=((start+4)&~3)+4*(literal&255);
    if(pool<start+8||pool+4>b.length||
       rows.some(r=>over(pool+ROM,4,r.source,r.role==="fill"?4:r.bytes)))return null;
    const address=w(pool)+4*(read>>>6&31);
    if(address<0x03000000||address+4>0x03008000||(address&3))return null;
    const region=rows.filter(r=>r.bytes&&over(r.destination,r.bytes,address,4));
    if(region.length!==1)return null;
    const r=region[0],offset=address-r.destination, backing=r.source-ROM+offset;
    if(r.role!=="copy"||offset<0||offset+4>r.bytes||(offset&3)||backing<0xc0||backing+4>b.length||
       over(backing,4,owner,start+8-owner)||over(backing,4,pool,4))return null;
    return {scope:"emitted-corridor-structural-owner-only",kind:"mutable-additive-u32-cell",
        rowOffset:offset,byteLanes:[offset,offset+1,offset+2,offset+3],
        site,blockKey};
};
