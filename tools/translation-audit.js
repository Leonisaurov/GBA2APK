"use strict";

module.exports=function translationAudit({entry,blocks,discarded,budget}){
    const code=new Map(blocks.map(b=>[b.key,b]));
    const seen=new Set(), stack=[entry];
    const missing=new Map(), indirect=[], external=[], unsupported=[];
    const instructions={arm:new Map(),thumb:new Map()};
    for(let i=0;i<stack.length;i++){
        const key=stack[i];
        if(seen.has(key))continue;
        seen.add(key);
        const block=code.get(key);
        if(!block){if(!missing.has(key))missing.set(key,{from:null,target:key,discarded:discarded.has(key)});continue;}
        // Relocation aliases in the recovered compiler carry the original
        // block's ROM edges. Do not represent those as relocated edges.
        if(block.aliasOf!==undefined){external.push({block:key,kind:"relocated-edges-not-audited"});continue;}
        const mode=key&1?"thumb":"arm";
        // Deduplicate block splits and compare modes separately: the same
        // address can be reached with a distinct instruction width.
        for(const line of block.lines??[]){
            const m=/^\s*\/\* 0x([0-9a-f]+):\s*(.*)$/i.exec(line);
            if(m){
                const name=/^[a-z][a-z0-9.]*/i.exec(m[2]);
                instructions[mode].set(parseInt(m[1],16),name?name[0].toLowerCase():"other");
            }
        }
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
    const instructionModes={};
    for(const [mode,sites] of Object.entries(instructions)){
        const counts=new Map();
        for(const name of sites.values())counts.set(name,(counts.get(name)??0)+1);
        instructionModes[mode]={uniqueSites:sites.size,byMnemonic:Object.fromEntries([...counts].sort())};
    }
    return {
        version:1,scope:"entry and emitted static edges only; no runtime proof",
        entry,budget,budgetReached:blocks.filter(x=>x.aliasOf===undefined).length>=budget,
        translatedBlocks:blocks.length,reachableEmittedBlocks:[...seen].filter(k=>code.has(k)).length,
        completeGameProven:false,findings,
        coverage:{instructions:{scope:"unique emitted instruction addresses reached by the audited static graph",modes:instructionModes}},
        examples:{missingStaticEdges:[...missing.values()].slice(0,24),indirect:indirect.slice(0,24),
            externalDirectEdges:external.slice(0,24),unloweredSites:unsupported.slice(0,24)}
    };
};
