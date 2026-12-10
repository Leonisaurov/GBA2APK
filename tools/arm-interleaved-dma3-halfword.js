"use strict";

// Decode one original-byte ARM transaction. Rooting, exclusivity of entry,
// incoming DMA-idle state and source ownership are independent obligations.
// A successful receipt is for ordered physical bytes, never executable
// admission or proof that a whole image is installed on every incoming path.
const ROM=0x08000000,DMA3=0x040000d4,MAX_BYTES=256;
const intersects=(a,n,b,m)=>a<b+m&&b<a+n;
const u32=n=>Number.isSafeInteger(n)&&n>=0&&n<=0xffffffff;
function physical(start,bytes) {
    if(!u32(start)||start<0x02000000||start>=0x04000000||(start&1))return null;
    const iwram=start>=0x03000000,mask=iwram?0x7fff:0x3ffff;
    const lane=start&mask,limit=iwram?0x7ffc:0x40000;
    return lane+bytes<=limit?(iwram?0x03000000:0x02000000)+lane:null;
}
function extract(rom,entry,{attestPath,attestOwner}={}) {
    const fail=reason=>({status:"indeterminate",reason,admission:false});
    if(!Buffer.isBuffer(rom)||rom.length>0x02000000||
        typeof attestPath!=="function"||typeof attestOwner!=="function")return fail("input");
    const fit=(a,n)=>u32(a)&&a>=ROM+0xc0&&a+n<=ROM+rom.length;
    if(!fit(entry,28)||(entry&3))return fail("code-range");
    const word=a=>rom.readUInt32LE(a-ROM);
    const sites=Array.from({length:7},(_,i)=>entry+4*i);
    const literal=(pc,r)=>{
        const op=word(pc),rd=(op>>>12)&15;
        if(rd===15||(r!==null&&rd!==r)||((op&0xff7f0000)>>>0)!==0xe51f0000)return null;
        const address=pc+8+((op&0x00800000)?1:-1)*(op&0xfff);
        if(!fit(address,4)||(address&3)||intersects(address,4,entry,28))return null;
        return Object.freeze({site:pc,register:rd,address,value:word(address)});
    };
    const base=literal(sites[0],null),sad=literal(sites[1],null);
    if(!base||!sad||base.value!==DMA3||base.register===sad.register)return fail("argument-producer");
    const store=(site,offset)=>word(site)===((0xe5800000|(base.register<<16)|(sad.register<<12)|offset)>>>0);
    const dad=literal(sites[3],sad.register),cnt=literal(sites[5],sad.register);
    if(!dad||!cnt||!store(sites[2],0)||!store(sites[4],4)||!store(sites[6],8))return fail("mmio-order");
    // Exact enable/16-bit/immediate/increment with no IRQ, repeat, reload
    // or mode flags. Zero is DMA3's large implicit count, never accepted.
    const count=cnt.value&0xffff,bytes=count*2;
    if((cnt.value>>>16)!==0x8000||count===0||bytes>MAX_BYTES)return fail("mode-or-count");
    const source=sad.value,destination=dad.value,canonical=physical(destination,bytes);
    const literals=Object.freeze([base,sad,dad,cnt]);
    if((source&1)||!fit(source,bytes)||intersects(source,bytes,entry,28)||
        literals.some(x=>intersects(source,bytes,x.address,4)))return fail("source-range");
    if(canonical===null)return fail("destination-range");
    const path=Object.freeze({entry,end:entry+28,site:sites[6],sites:Object.freeze(sites),literals});
    const incoming=attestPath(path);
    if(incoming?.rooted!==true||incoming?.noInteriorEntry!==true||incoming?.dma3Idle!==true)
        return fail("root-or-idle-unattested");
    const o=attestOwner(Object.freeze({source,bytes,path}));
    if(o?.provenance!=="attested-immutable-rom-owner"||typeof o.id!=="string"||
        !o.id||o.id.length>64||!u32(o.bytes)||!o.bytes||!fit(o.source,o.bytes)||
        source<o.source||source+bytes>o.source+o.bytes||
        intersects(o.source,o.bytes,entry,28)||literals.some(x=>intersects(o.source,o.bytes,x.address,4)))
        return fail("owner-unattested-or-overlapping");
    const effect=Object.freeze({kind:"copy",site:sites[6],source,destination,bytes,owner:o.id,
        provenance:"attested-rom-to-wram-transfer"});
    return Object.freeze({status:"proved-receipt",admission:false,path,canonical,count,effect});
}
module.exports={extract};
