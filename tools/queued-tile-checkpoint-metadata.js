"use strict";

const EW=0x02000000,IW=0x03000000,CAP=16;
const address=(a,n)=>Number.isSafeInteger(a)&&Number.isSafeInteger(n)&&n>0&&
    (a>=EW&&a<=EW+0x40000-n||a>=IW&&a<=IW+0x8000-n);

// Only counts inherited from material page publications and consumers.
// A typed pointer atlas without material pages does not authorize a DMA
// receipt and does not have a layout for this checkpoint contract.
function countAddresses(proof){
    if(!proof)return [];
    const {plans,publications,transfers}=proof;
    if(!Array.isArray(plans)||plans.length>CAP||!(publications instanceof Map)||!(transfers instanceof Map))
        throw new Error("Invalid queued DMA proof collection");
    const queues=new Map(),over=(a,n,b,m)=>a<b+m&&b<a+n;
    for(const plan of plans){
        if(plan.materialPages===undefined)continue;
        if(!Array.isArray(plan.materialPages)||!plan.materialPages.length||plan.materialPages.length>8)
            throw new Error("Invalid queued DMA material pages");
        for(const b of plan.materialPages){
            if(!address(b.count,1)||!address(b.rows,20*12)||(b.rows&3)||over(b.count,1,b.rows,20*12)||
                !publications.has(b.publish)||!transfers.has(b.drain))
                throw new Error("Invalid queued DMA checkpoint layout");
            const prior=queues.get(b.count);
            if(prior!==undefined&&prior!==b.rows)
                throw new Error("Conflicting queued DMA checkpoint layout");
            for(const [counter,rows] of queues)if(counter!==b.count&&
                (over(b.rows,240,rows,240)||over(b.rows,240,counter,1)||over(rows,240,b.count,1)))
                throw new Error("Overlapping queued DMA checkpoint layouts");
            queues.set(b.count,b.rows);
        }
    }
    if(queues.size>CAP)throw new Error("Too many queued DMA checkpoint layouts");
    return [...queues.keys()].sort((a,b)=>a-b);
}
// Verify the exact emitted producer and consumer at their original Thumb
// sites. A recognized but entirely uncompiled queue doesn't own runtime RAM.
// Partial emission must not yield a misleading empty/complete metadata set.
function compiledAddresses(proof,blocks){
    if(!proof)return [];
    countAddresses(proof);
    const guards=new Map();
    for(const [mapping,sources] of [[proof.publications,"publish"],[proof.transfers,"drain"]])
        for(const [at,arms] of mapping){
            if(!Array.isArray(arms)||!arms.length||guards.has(at))throw Error("Invalid queue guard collection");
            guards.set(at,{seen:0,exact:0,source:sources,prefix:"if(!("+arms.join("||")+")){"});
        }
    for(const block of blocks){
        if(!(block.key&1)||block.aliasOf!==undefined)continue;
        for(let i=0;i+1<block.lines.length;i++){
            const m=/^  \/\* 0x([0-9a-f]+):/.exec(block.lines[i]);
            const expected=m&&guards.get(parseInt(m[1],16));
            if(expected){
                expected.seen++;
                if(block.lines[i+1].trim().startsWith(expected.prefix))expected.exact++;
            }
        }
    }
    const plans=[];
    for(const p of proof.plans){
        const materialPages=(p.materialPages??[]).filter(({publish,drain})=>{
            const a=guards.get(publish),b=guards.get(drain);
            if(!a?.seen&&!b?.seen)return false;
            if(!a?.seen||!b?.seen||a.exact!==a.seen||b.exact!==b.seen)
                throw Error("Unverified emitted native queue guard");
            return true;
        });
        if(materialPages.length)plans.push({materialPages});
    }
    return countAddresses({...proof,plans});
}
function emitProgramField(src,counts){
    if(!src.endsWith("}\n")||src.includes("HEADLESS_QUEUE_COUNTS")||!src.includes("boolean NO_CARTRIDGE=true;"))
        throw Error("Expected detached Program.java for Headless metadata");
    return src.slice(0,-2)+"  private static final int[] HEADLESS_QUEUE_COUNTS={"+counts.join(",")+"};\n}\n";
}
module.exports={countAddresses,compiledAddresses,emitProgramField};
