"use strict";

// Derive a closed *whole payload* partition for a bounded, standalone
// startup image. No image/map supplied by the caller is an authority.
const {inspect}=require("./thumb-bl-continuation-witness.js");
const {prepare}=require("./late-thumb-leaf-candidate.js");
const B=0x08000000, PAYLOAD=0xc0, MAX=0x1000, MAX_STATES=256;
const signed=(x,n)=>x<<(32-n)>>(32-n);

function derive(rom,blocks,erasedTail){
    const fail=reason=>({status:"indeterminate",reason,admission:false});
    if(!Buffer.isBuffer(rom)||rom.length<PAYLOAD+16||rom.length>MAX||
        !Array.isArray(blocks)||blocks.length>MAX_STATES||rom[0xb2]!==0x96)return fail("input");
    if(erasedTail===undefined)erasedTail=rom.length;
    if(!Number.isSafeInteger(erasedTail)||erasedTail<PAYLOAD+16||erasedTail>rom.length)return fail("bounds");
    const fits=(p,n)=>p>=PAYLOAD&&p+n<=erasedTail;
    const w=p=>rom.readUInt32LE(p),h=p=>rom.readUInt16LE(p);
    const owned=new Int16Array(rom.length),code=new Map();
    function mark(p,n,type){
        if(!fits(p,n))return false;
        for(let i=p;i<p+n;i++)if(owned[i]!==0&&owned[i]!==p+1)return false;
        if(code.has(p)&&code.get(p)!==type)return false;
        for(let i=p;i<p+n;i++)owned[i]=p+1;
        code.set(p,type);
        return true;
    }
    const head=w(0),arm=8+4*signed(head&0xffffff,24);
    if(head>>>24!==0xea||(arm&3)||!fits(arm,8))return fail("reset");
    const ldr=w(arm),reg=(ldr>>>12)&15,pool=arm+8+((ldr&0x00800000)?1:-1)*(ldr&4095);
    if(((ldr&0xff7f0000)>>>0)!==0xe51f0000||reg>=13||w(arm+4)!==((0xe12fff10|reg)>>>0)||
        (pool&3)||!mark(arm,4,"arm")||!mark(arm+4,4,"arm")||!mark(pool,4,"data"))return fail("veneer");
    const pointer=w(pool);
    if(!(pointer&1))return fail("entry-mode");
    const entry=pointer-B-1;
    const graph=[entry],seen=new Set(),calls=new Map();
    while(graph.length){
        const p=graph.pop();
        if(seen.has(p))continue;
        if(seen.size>=MAX_STATES||!fits(p,2)||(p&1))return fail("thumb-bounds");
        seen.add(p);
        const op=h(p);
        if((op&0xf800)===0xf000){
            if(!fits(p,4)||(h(p+2)&0xf800)!==0xf800||!mark(p,4,"bl"))return fail("thumb-pair");
            const target=p+4+4096*signed(op&2047,11)+2*(h(p+2)&2047);
            if((target&1)||!fits(target,2)||h(target)!==0x4770||!mark(target,2,"callee"))return fail("callee");
            calls.set(p,target);
            // This exact architectural instruction consumes the call's LR.
            graph.push(p+4);
        }else{
            if(!mark(p,2,"thumb"))return fail("code-overlap");
            if((op&0xf800)===0xe000)graph.push(p+4+2*signed(op&2047,11));
            else if((op&0xf000)===0xd000&&((op>>>8)&15)<14)graph.push(p+2,p+4+2*signed(op&255,8));
            else return fail("unmodeled-thumb-ingress");
        }
    }
    // Data outside the interpreted reset/veneer/graph is admitted only as
    // erased padding. No resource type or unreachable code is guessed.
    for(let i=PAYLOAD;i<rom.length;i++)if(!owned[i]&&rom[i]!==0xff)return fail("unclassified-payload");
    const inventory=new Map();
    for(const block of blocks){
        if(!block||!Number.isSafeInteger(block.key)||inventory.has(block.key)||!Array.isArray(block.lines)||
            !Array.isArray(block.succs)||block.aliasOf!==undefined||block.auditRoot==="pointer-scan")
            return fail("non-stock-inventory");
        const offset=(block.key&~1)-B,role=code.get(offset);
        if(!role||role==="data"||(role==="arm")===!!(block.key&1))return fail("unrooted-inventory");
        inventory.set(block.key,block);
    }
    const missing=[...calls].filter(([,target])=>!inventory.has(B+target+1));
    if(missing.length!==1)return fail("not-one-missing-call");
    const [site,target]=missing[0],siteAddress=B+site,targetKey=B+target+1;
    const isCaller=block=>block.succs.some(e=>e?.auditDirect?.site===siteAddress&&e.addr===targetKey-1);
    const callers=blocks.filter(isCaller);
    if(callers.length!==1)return fail("caller-inventory");
    const source=callers[0],successor=source.succs.find(e=>e?.addr===siteAddress+4&&e.local===true);
    const witness=inspect(rom,{source,successor,site:siteAddress,inventory,erasedTail});
    if(witness.status!=="potential"||witness.reason!=="callee-not-admitted"||witness.target!==targetKey||
        !inventory.has(witness.resume))return fail("call-witness");

    const protectedSpans=[{start:B,end:B+target},{start:B+target+2,end:B+rom.length}].filter(x=>x.start<x.end);
    const authority={blocks,source,rootWitness:"independent-complete",protectedEvidence:"independent-complete",protectedSpans};
    const plan=prepare(rom,{blocks,source,successor,site:siteAddress,authority,erasedTail,allowance:1});
    if(plan.status!=="prepared")return fail("planner-"+plan.reason);
    return {status:"prepared-closed-startup",admission:false,plan,site:siteAddress,root:B+entry+1,
        codeStarts:code.size-1,thumbCalls:calls.size};
}
module.exports={derive};
