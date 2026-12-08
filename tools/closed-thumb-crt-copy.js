"use strict";

// Bounded compiler adapter; never derives ownership from the LDM's source
// literal. The caller must supply independent typed source evidence. This
// module verifies its binding to the input and jointly proves the closed
// reset/Thumb graph; it grants no new executable entries.
const {createHash}=require("node:crypto");
const {inspect}=require("./thumb-counted-multiple-copy.js");
const {lower}=require("./typed-cart-load-consumer.js");
const {lower:lowerCompact}=require("./thumb-compact-interval-load.js");
const {translateThumb}=require("./arm.js");
const B=0x08000000;
const sign=(n,w)=>n<<(32-w)>>(32-w);

function install(rom,blocks,evidence){
    const no=reason=>({status:"unchanged",reason,admission:false});
    if(!Buffer.isBuffer(rom)||rom.length<0xd8||rom.length>4096||
        rom[0xb2]!==0x96||!Array.isArray(blocks)||!evidence||
        evidence.version!==1||evidence.sha256!==createHash("sha256").update(rom).digest("hex"))
        return no("input");
    const {claim}=evidence;
    if(!claim||claim.type!=="immutable-copy-source"||
        !Number.isSafeInteger(claim.start)||!Number.isSafeInteger(claim.bytes)||
        claim.start<B+0xc0||claim.bytes<4||claim.bytes>rom.length||
        claim.start-B>rom.length-claim.bytes||claim.start%4||claim.bytes%4||
        !Array.isArray(claim.cells)||(claim.aliases??[]).length)
        return no("source-ownership");
    const used=new Uint8Array(rom.length), protectedSpans=[];
    function protect(p,n){
        if(p<0xc0||p>rom.length-n||used.subarray(p,p+n).some(Boolean))return false;
        used.fill(1,p,p+n);
        protectedSpans.push({start:B+p,bytes:n});
        return true;
    }
    const w=p=>rom.readUInt32LE(p), h=p=>rom.readUInt16LE(p);
    const reset=w(0),veneer=8+4*sign(reset&0xffffff,24);
    if(reset>>>24!==0xea||veneer%4||!protect(veneer,8))return no("reset");
    const ldr=w(veneer),reg=(ldr>>>12)&15,
        pool=veneer+8+(ldr&0x800000?1:-1)*(ldr&4095);
    if(((ldr&0xff7f0000)>>>0)!==0xe51f0000||reg>=13||
        w(veneer+4)!==((0xe12fff10|reg)>>>0)||pool%4||!protect(pool,4))
        return no("veneer");
    const raw=w(pool), pred=raw-B-1;
    if(!(raw&1)||pred%2||!protect(pred,2))return no("mode");
    const jump=h(pred), entry=pred+4+2*sign(jump&2047,11);
    if((jump&0xf800)!==0xe000||!protect(entry,16)||h(entry+14)!==0xe7ff||!protect(entry+16,2)||h(entry+16)!==0xe7fe)
        return no("closed-entry");
    // Only these three instructions can claim literal words. The loop's
    // independent evidence and exact effect matching happen below.
    for(let i=0;i<3;i++){
        const p=entry+2*i,op=h(p);
        if((op&0xf800)===0x4800&&!protect(((p+4)&~3)+4*(op&255),4))
            return no("literal-overlap");
    }
    const from=claim.start-B,end=from+claim.bytes;
    if(used.subarray(from,end).some(Boolean))return no("source-overlap");
    used.fill(1,from,end);
    for(let i=0xc0;i<rom.length;i++)if(!used[i]&&rom[i]!==0xff)return no("unclassified-payload");
    const incoming=new Map();
    for(let i=0;i<8;i++){
        const p=B+entry+2*i;
        const ins=i===0?[B+pred]:i===3?[p-2,p+6]:[p-2];
        incoming.set(p,{complete:true,from:new Set(ins)});
    }
    return finish(rom,blocks,claim,entry,pred,incoming,protectedSpans,evidence.expectedDestination);
}

function finish(rom,blocks,claim,entry,pred,incoming,protectedSpans,expectedDestination){
    const no=reason=>({status:"unchanged",reason,admission:false});
    const plan=inspect(rom,{entry:B+entry,predecessor:B+pred,incoming,
        owns:({start,end,kind})=>kind==="initialized-data"&&
            start===claim.start&&end===claim.start+claim.bytes});
    if(!plan)return no("copy-proof");
    if(expectedDestination!==undefined&&plan.destination!==expectedDestination)return no("elf-destination");
    const marker=`  /* 0x${plan.load.toString(16)}:`, matches=[];
    for(const b of blocks){
        if(!b||!Array.isArray(b.lines))return no("unknown-inventory");
        for(let i=0;i<b.lines.length;i++)if(b.lines[i].startsWith(marker))
            matches.push({b,i:i+1});
    }
    // The stock emitter inlines the first iteration into the initializer
    // block and also emits the loop head for the original BNE backedge.
    // Stage both exact renderings, or neither.
    const expected=new Set([plan.entry+1,plan.load+1]);
    if(matches.length!==expected.size)return no("emitted-site");
    const stock=translateThumb(rom.readUInt16LE(plan.load-B),plan.load,null);
    if(!stock)return no("emitted-effect");
    for(const {b,i} of matches){
        if(!expected.delete(b.key)||b.aliasOf!==undefined||b.auditRoot==="pointer-scan")
            return no("emitted-owner");
        const actual=b.lines[i];
        if(typeof actual!=="string"||actual.trim()!==stock.trim())return no("emitted-effect");
    }
    const common={key:plan.load+1,original:stock,claims:[claim],protectedSpans};
    let result;
    if(plan.iterations<=32){
        // Keep the legacy rendering unchanged for already verified short copies.
        const options=Array.from({length:plan.iterations},(_,i)=>
            ({id:claim.id,address:plan.source+i*plan.bytesPerIteration}));
        result=lower(rom,{...common,options});
        if(result.status!=="guarded-typed-cart-load-multiple"||
            result.accepted!==plan.iterations||result.denied!==0)return no("immutable-lanes");
    }else{
        // The compact renderer verifies every source word before emitting one
        // closed range/stride guard. No partial iteration set is admissible.
        result=lowerCompact(rom,{...common,start:plan.source,bytes:plan.bytes,id:claim.id});
        if(result.status!=="guarded-compact-thumb-interval-load"||
            result.iterations!==plan.iterations||result.words!==plan.bytes/4||
            result.stride!==plan.bytesPerIteration||result.base!==plan.registers.src||
            !result.writeback||result.registers.length!==plan.lanes.length||
            !plan.lanes.every((r,i)=>r===result.registers[i]))return no("immutable-lanes");
    }
    for(const {b,i} of matches){
        const actual=b.lines[i];
        b.lines[i]=actual.replace(actual.trim(),()=>result.code);
    }
    return {status:"lowered-one-closed-copy",site:plan.load,iterations:plan.iterations,
        lanes:plan.lanes.length,admission:false};
}

module.exports={install};
