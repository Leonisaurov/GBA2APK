"use strict";

// Verify a bounded selector remains valid on every edge reaching a transfer.
// Input is an explicit physical-PC CFG supplied by a decoder/provenance
// analysis, not a CFG recovered here. "complete" must attest all possible
// roots, targets and selector writes; never set it for guessed edges. Each
// block boundary must be an actual instruction start. A guard is a decoded
// terminal unsigned test of the same selector, on its unmodified value.
//
// The load and transfer must form the supplied indivisible transfer span.
// This verifier does not prove table immutability, target validity, opcode
// semantics, or an external caller's completeness assertion.
function proveTransferEntry(cfg, request) {
    const fail = reason => ({ok:false,reason});
    const pc = n => Number.isSafeInteger(n) && n >= 0 && n <= 0xffffffff && n % 2 === 0;
    if(cfg?.complete!==true||!Array.isArray(cfg.blocks)||!cfg.blocks.length||cfg.blocks.length>4096||
        !Array.isArray(cfg.roots)||!cfg.roots.length||cfg.roots.length>cfg.blocks.length)
        return fail("incomplete-graph");
    const {entry,end,selector,limit}=request??{};
    if(!pc(entry)||!pc(end)||entry>=end||typeof selector!=="string"||!selector||
        !Number.isSafeInteger(limit)||limit<1||limit>65536)
        return fail("invalid-transfer");
    const blocks=new Map();
    for(const block of cfg.blocks){
        if(!pc(block?.start)||!pc(block.end)||block.start>=block.end||blocks.has(block.start)||
            typeof block.preservesSelector!=="boolean"||!Array.isArray(block.edges)||block.edges.length>256||
            block.edges.some(e=>!pc(e?.to)))
            return fail("invalid-block");
        blocks.set(block.start,block);
    }
    let priorEnd=-1;
    for(const block of [...blocks.values()].sort((a,b)=>a.start-b.start)){
        if(block.start<priorEnd)return fail("overlapping-block");
        priorEnd=block.end;
    }
    const transfer=blocks.get(entry);
    if(transfer?.end!==end||transfer.guard!==undefined)return fail("transfer-not-indivisible");
    if(!transfer.preservesSelector)return fail("transfer-clobbers-selector");
    if(cfg.roots.some(root=>!blocks.has(root))||new Set(cfg.roots).size!==cfg.roots.length)
        return fail("invalid-root");
    for(const block of blocks.values()){
        if(block.edges.some(e=>!blocks.has(e.to)))return fail("missing-or-interior-edge");
        if(block.guard!==undefined){
            const g=block.guard;
            if(!g||g.selector!==selector||g.limit!==limit||g.op!=="unsigned-lt"||
                block.edges.length!==2||!block.edges.some(e=>e.outcome==="pass")||
                !block.edges.some(e=>e.outcome==="fail")||
                block.edges[0].to===block.edges[1].to)
                return fail("unproved-guard-edges");
        }else if(block.edges.some(e=>e.outcome!==undefined))return fail("unproved-guard-edges");
    }

    // Explore the two abstract states separately. In particular, a merge
    // is safe only if every incoming path supplies a valid selector bound.
    // A reachable unchecked transfer rejects even if reached by a valid path
    // first. A modifying block kills a bound; a terminal guard can establish
    // a new one after that block's last selector write.
    // Each block's two states expand once, bounding total enqueues by the
    // root count plus twice the number of explicit edges.
    const todo=cfg.roots.map(root=>[root,false]), seen=new Map();
    let reached=false;
    for(let i=0;i<todo.length;i++){
        const [at,proved]=todo[i], mask=proved?2:1;
        if((seen.get(at)??0)&mask)continue;
        seen.set(at,(seen.get(at)??0)|mask);
        if(at===entry){
            if(!proved)return fail("unchecked-transfer");
            reached=true;
        }
        const block=blocks.get(at);
        for(const e of block.edges){
            const valid=block.guard===undefined ? proved&&block.preservesSelector : e.outcome==="pass";
            todo.push([e.to,valid]);
        }
    }
    return reached?{ok:true,reachableBlocks:seen.size}:fail("unreachable-transfer");
}

module.exports={proveTransferEntry};
