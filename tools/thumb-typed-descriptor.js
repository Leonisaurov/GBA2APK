"use strict";

const {createGuardedMemory}=require("./guarded-memory");
const {translateThumb}=require("./arm.js");
const ROM=0x08000000;
const overlap=(a,b)=>a.start<b.start+b.bytes&&b.start<a.start+a.bytes;
const sign=(i,n)=>i<<(32-n)>>(32-n);

// A bounded reader with two independent receipts: original reset ingress
// through a literal ARM veneer, and one independently typed resource span.
// This planner does not invent ownership, discover general roots or admit
// execution. The stock operation also remains the fallback on a live miss.
function inspect(rom,entry,{claims,protectedRanges}={}){
    const refuse=reason=>({status:"indeterminate",reason,admission:false});
    if(!Buffer.isBuffer(rom)||rom.length<0xc4||rom.length>0x2000000||
        !Number.isSafeInteger(entry)||!(entry&1))
        return refuse("image-or-entry");
    const fit=(p,n)=>Number.isSafeInteger(p)&&Number.isSafeInteger(n)&&
        p>=ROM+0xc0&&n>0&&p<=ROM+rom.length-n;
    const w=p=>rom.readUInt32LE(p-ROM),h=p=>rom.readUInt16LE(p-ROM);
    const header=w(ROM), boot=ROM+8+4*sign(header&0xffffff,24);
    if(header>>>24!==0xea||!fit(boot,8))return refuse("reset-root");
    const load=w(boot), r=(load>>>12)&15;
    const armPool=boot+8+((load&0x00800000)?1:-1)*(load&4095);
    // MOV LR,PC before BX is optional, but only with an exact decoded
    // register-preserving veneer. No scan of literal pointers or raw seeds.
    const jump=fit(boot,12)&&w(boot+4)===0xe1a0e00f?boot+8:boot+4;
    if(r>=13||((load&0xff7ff000)>>>0)!==(0xe51f0000|(r<<12))>>>0||
        w(jump)!==(0xe12fff10|r)>>>0||!fit(armPool,4)||(armPool&3)||
        (armPool>=boot&&armPool<=jump)||w(armPool)!==entry)
        return refuse("veneer-root");
    const p=entry-1;
    if(!fit(p,6))return refuse("reader-range");
    const first=h(p),base=(first>>>8)&7,adr=(first&0xf800)===0xa000;
    if(!adr&&(first&0xf800)!==0x4800)return refuse("base-producer");
    const anchor=((p+4)&~3)+4*(first&255);
    if(!adr&&!fit(anchor,4))return refuse("base-literal");
    const record=adr?anchor:w(anchor);
    let at=p+2,op=h(at),index,offset,width;
    if((op&0xf800)===0x2000){
        // MOVS low-index,#constant followed by exact unsigned indexed load.
        // This instruction (and all its flags) remain original.
        index=(op>>>8)&7;
        offset=op&255;
        if(index===base||!fit(p,8))return refuse("index-producer");
        at+=2;op=h(at);
        width=({0x5800:4,0x5a00:2})[op&0xfe00];
        if((op>>>6&7)!==index)return refuse("load-index");
    }else{
        width=({0x6800:4,0x8800:2})[op&0xf800];
        offset=((op>>>6)&31)*(width||1);
    }
    if(!width||(op>>>3&7)!==base||h(at+2)!==0x4770)return refuse("load-or-return");
    const site=Object.freeze({width,base,dst:op&7,...(index===undefined?{offset}:{index}),romLength:rom.length});
    const bytes=[{start:boot,bytes:jump+4-boot},{start:armPool,bytes:4},{start:p,bytes:at+4-p}];
    if(!adr)bytes.push({start:anchor,bytes:4});
    const valid=x=>x&&fit(x.start,x.bytes);
    if(!Array.isArray(claims)||claims.length>128||!claims.every(valid)||
        !Array.isArray(protectedRanges)||protectedRanges.length>128||!protectedRanges.every(valid))
        return refuse("ownership-inventory");
    if(bytes.some((a,i)=>bytes.slice(i+1).some(b=>overlap(a,b))))return refuse("code-literal-overlap");
    const address=record+offset, cell={start:address,bytes:width};
    const touching=claims.filter(x=>overlap(x,cell));
    const owner=touching[0];
    if(touching.length!==1||owner.start!==record||owner.type!=="immutable-resource-descriptor"||
        typeof owner.owner!=="string"||!owner.owner.trim()||owner.bytes>64||address%width||
        address>record+owner.bytes-width)
        return refuse("descriptor-owner");
    if([...bytes,...protectedRanges].some(x=>overlap(owner,x))||
        claims.some(x=>x!==owner&&overlap(owner,x)))return refuse("descriptor-overlap");
    const key=at+1, backing=rom.readUIntLE(address-ROM,width);
    const original=translateThumb(op,at,null);
    const guard=createGuardedMemory();
    return {status:"guarded-descriptor-cell",key,address,backing,site,admission:false,
        lower(line,originalKey){
            if(originalKey!==key||typeof line!=="string"||
                (line.trim()!==original&&line.trim()!==original.replace(/gba_/g,"g.")))return line;
            return guard.lower(line,[[owner.owner,{cell:{address,width,backing}}]],key,site);
        }};
}
module.exports={inspect};
