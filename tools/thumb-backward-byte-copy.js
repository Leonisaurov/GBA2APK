"use strict";
const {createGuardedMemory}=require("./guarded-memory");
const B=0x08000000;
const overlap=(a,b)=>a.start<b.start+b.bytes&&b.start<a.start+a.bytes;

// An exact Thumb-1 leaf: two literal operands, one to four distinct 4-byte
// chunks, each copied by LDRB/STRB in lane order 3,2,1,0, then BX LR.
// Independent ownership is supplied, not inferred from the copy pattern.
function inspect(rom,entry,{claims,protectedRanges}={}){
    const refuse=reason=>({status:"indeterminate",reason,admission:false});
    if(!Buffer.isBuffer(rom)||rom.length>0x2000000||!Number.isSafeInteger(entry)||!(entry&1))
        return refuse("image-or-entry");
    const p=entry-1,fit=(a,n)=>Number.isSafeInteger(a)&&Number.isSafeInteger(n)&&
        n>0&&a>=B+0xc0&&a<=B+rom.length-n;
    const h=a=>rom.readUInt16LE(a-B),w=a=>rom.readUInt32LE(a-B);
    if(!fit(p,22))return refuse("producer-bounds");
    const literals=[p,p+2].map(a=>{
        const op=h(a),at=((a+4)&~3)+4*(op&255);
        return (op&0xf800)===0x4800&&fit(at,4)?{at,r:op>>>8&7,value:w(at)}:null;
    });
    if(literals.some(x=>!x)||literals[0].r===literals[1].r||literals[0].at===literals[1].at)
        return refuse("literal-producers");
    const first=h(p+4),store=h(p+6),sr=first>>>3&7,dr=store>>>3&7,temp=first&7;
    if(new Set([sr,dr,temp]).size!==3)return refuse("register-alias");
    const src=literals.find(x=>x.r===sr)?.value,dst=literals.find(x=>x.r===dr)?.value;
    if(src===undefined||dst===undefined)return refuse("literal-registers");
    let cursor=p+4,chunks=0;
    const loads=[];
    while(fit(cursor,2)&&h(cursor)!==0x4770){
        if(chunks===4||!fit(cursor,16))return refuse("copy-bound");
        for(let lane=3;lane>=0;lane--,cursor+=4){
            const offset=4*chunks+lane;
            if(h(cursor)!==(0x7800|(offset<<6)|(sr<<3)|temp)||
                h(cursor+2)!==(0x7000|(offset<<6)|(dr<<3)|temp))
                return refuse("lane-order-or-width");
            loads.push({key:cursor+1,offset});
        }
        chunks++;
    }
    if(!chunks||!fit(cursor,2)||h(cursor)!==0x4770)return refuse("return");
    const bytes=chunks*4,source={start:src,bytes};
    const limit=dst>=0x02000000&&dst<0x02040000?0x02040000:
        dst>=0x03000000&&dst<0x03008000?0x03007ffc:0;
    if(!fit(src,bytes)||!limit||dst+bytes>limit)return refuse("copy-span");
    const code={start:p,bytes:cursor+2-p};
    const pools=literals.map(x=>({start:x.at,bytes:4}));
    if(pools.some(x=>overlap(code,x))||[code,...pools].some(x=>overlap(source,x)))
        return refuse("code-or-pool-overlap");
    const valid=r=>r&&fit(r.start,r.bytes);
    if(!Array.isArray(claims)||claims.length>128||
        !Array.isArray(protectedRanges)||protectedRanges.length>128||
        ![...claims,...protectedRanges].every(valid))return refuse("inventory");
    const owners=claims.filter(x=>overlap(x,source)),owner=owners[0];
    if(owners.length!==1||owner.start!==src||owner.bytes!==bytes||
        owner.type!=="immutable-copy-source"||typeof owner.owner!=="string"||!owner.owner.trim())
        return refuse("exact-source-owner");
    if(protectedRanges.some(x=>overlap(source,x)))return refuse("protected-overlap");
    const guard=createGuardedMemory();
    const rows=loads.map(({key,offset})=>{
        const addr=src+offset,site={width:1,dst:temp,base:sr,offset,romLength:rom.length};
        const expr=`R[${sr}]+${offset}`;
        return {key,offset,lower(original,loadKey){
            if(loadKey!==key||typeof original!=="string")return original;
            const compact=original.replace(/\s+/g,"");
            const target=`R[${temp}]`;
            const output=`${target}=g.rb((${expr}));`;
            if(compact!==`${target}=(int)g.rb((${expr}));`&&
                compact!==output&&compact!==`${target}=(uint32_t)gba_rb((${expr}));`)return original;
            const replacement=guard.lower(output,[[owner.owner,{
                cell:{address:addr,width:1,backing:rom[addr-B]}}]],key,site);
            return replacement===output?original:replacement;
        }};
    });
    return {status:"guarded-backward-byte-copy",admission:false,entry,source:src,destination:dst,
        bytes,returnPC:cursor,rows};
}
module.exports={inspect};
