"use strict";

const {inspect}=require("./thumb-counted-install-audit");
const {createGuardedMemory}=require("./guarded-memory");
const ROM=0x08000000;
const MAX_RANGES=256;
const overlap=(a,b)=>a.start<b.start+b.bytes&&b.start<a.start+a.bytes;

// The caller supplies independently owned intervals; this planner does not
// discover ownership, establish global reachability, or admit execution from
// RAM. It only bridges an exact immutable source range at the original load.
function sourcePlan(rom,entry,{claims,protectedRanges}={}){
    const refuse=reason=>({status:"indeterminate",reason,admission:false});
    if(!Buffer.isBuffer(rom)||rom.length>0x2000000||!Number.isSafeInteger(entry))
        return refuse("invalid-image");
    const proof=inspect(rom,entry);
    if(!proof)return refuse("unproved-copy");
    const end=ROM+Math.min(rom.length,0x2000000);
    const valid=r=>r&&Number.isSafeInteger(r.start)&&Number.isSafeInteger(r.bytes)&&
        r.start>=ROM+0xc0&&r.bytes>0&&r.start<=end-r.bytes;
    if(!Array.isArray(claims)||claims.length>MAX_RANGES||
        !Array.isArray(protectedRanges)||protectedRanges.length>MAX_RANGES||
        [...claims].some(r=>!valid(r)||typeof r.owner!=="string"||!r.owner.trim()||
            !["immutable-copy-source","other-data","executable","literal"].includes(r.type))||
        [...protectedRanges].some(r=>!valid(r)))return refuse("invalid-inventory");

    const span={start:proof.source,bytes:proof.bytes};
    const touching=claims.filter(r=>overlap(span,r));
    if(touching.length!==1)return refuse(touching.length?"conflicting-claims":"missing-owner");
    const claim=touching[0];
    if(claim.type!=="immutable-copy-source"||claim.start!==span.start||claim.bytes!==span.bytes)
        return refuse("unproved-exact-owner");
    if(protectedRanges.some(r=>overlap(span,r)))return refuse("protected-overlap");

    const loadPc=entry-1+6,op=rom.readUInt16LE(loadPc-ROM);
    const site=Object.freeze({width:proof.width,dst:op&7,base:op>>>3&7,romLength:rom.length});
    const cells=[];
    for(let index=0;index<proof.iterations;index++){
        const address=proof.source+index*proof.width;
        const backing=rom.readUIntLE(address-ROM,proof.width);
        cells.push(Object.freeze({cell:Object.freeze({address,width:proof.width,backing})}));
    }
    Object.freeze(cells);
    const guard=createGuardedMemory(),key=loadPc+1,namespace=claim.owner;
    return {
        status:"guarded-source-plan",key,site,cells,owner:namespace,admission:false,
        // The tagged original load PC is required, not the block key; exact
        // operand shape and live raw bus address are independently guarded.
        lower(original,originalLoadKey){
            if(originalLoadKey!==key)return original;
            let candidate=original;
            if(site.width===1&&typeof original==="string"){
                const compact=original.replace(/\s+/g,"");
                const {dst,base}=site;
                // Stock Thumb Java byte loads explicitly cast the unsigned
                // Game.rb return to int. Only strip that exact no-op form.
                if(compact===`R[${dst}]=(int)g.rb((R[${base}]+0));`)
                    candidate=`R[${dst}]=g.rb((R[${base}]+0));`;
            }
            const lowered=guard.lower(candidate,[[namespace,cells]],key,site);
            return lowered===candidate?original:lowered;
        }
    };
}
module.exports={sourcePlan};
