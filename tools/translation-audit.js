"use strict";

module.exports=function translationAudit({entry,blocks,discarded,budget}){
    const code=new Map(blocks.map(b=>[b.key,b]));
    const seen=new Set(), stack=[entry];
    const missing=new Map(), indirect=[], external=[], unsupported=[];
    for(let i=0;i<stack.length;i++){
        const key=stack[i];
        if(seen.has(key))continue;
        seen.add(key);
        const block=code.get(key);
        if(!block){if(!missing.has(key))missing.set(key,{from:null,target:key,discarded:discarded.has(key)});continue;}
        // Relocation aliases in the recovered compiler carry the original
        // block's ROM edges. Do not represent those as relocated edges.
        if(block.aliasOf!==undefined){external.push({block:key,kind:"relocated-edges-not-audited"});continue;}
        for(const successor of block.succs){
            const target=(successor.addr&~1)|Number(successor.thumb);
            if(!code.has(target)&&!missing.has(target))
                missing.set(target,{from:key,target,discarded:discarded.has(target)});
            else if(!seen.has(target)&&code.has(target))stack.push(target);
        }
        if(block.auditExit)indirect.push({block:key,...block.auditExit});
        if(block.auditUnsupported!==null&&block.auditUnsupported!==undefined)
            unsupported.push({block:key,site:block.auditUnsupported});
        for(const target of block.auditExternal??[])external.push({block:key,...target});
    }
    const findings={missingStaticEdges:missing.size,
        unresolvedIndirect:indirect.filter(x=>x.kind!=="return").length,
        indirectReturns:indirect.filter(x=>x.kind==="return").length,
        externalDirectEdges:external.length,unloweredSites:unsupported.length};
    return {
        version:1,scope:"entry and emitted static edges only; no runtime proof",
        entry,budget,budgetReached:blocks.filter(x=>x.aliasOf===undefined).length>=budget,
        translatedBlocks:blocks.length,reachableEmittedBlocks:[...seen].filter(k=>code.has(k)).length,
        completeGameProven:false,findings,
        examples:{missingStaticEdges:[...missing.values()].slice(0,24),indirect:indirect.slice(0,24),
            externalDirectEdges:external.slice(0,24),unloweredSites:unsupported.slice(0,24)}
    };
};
