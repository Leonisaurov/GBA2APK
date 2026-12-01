"use strict";

// Central composition for resource proofs which replace a memory operation.
// Providers describe when the original operation may be specialized and
// the exact register/writeback effects. None gets a generic cart reader.
function createGuardedMemory(){
    const sites=new Map();
    function lower(original,choices,key){
        if(original===null||original===undefined)return original;
        let conditions,conflicts;
        for(const [owner,rows] of choices){
            for(const row of Array.isArray(rows)?rows:[rows]){
                if(!row)continue;
                if(typeof row.guard!=="string"||!row.guard.trim()||
                    typeof row.assignment!=="string"||!row.assignment.trim())
                    throw new Error("Prueba de memoria inválida: "+owner);
                if(!conditions){conditions=new Map();conflicts=new Set();}
                const prior=conditions.get(row.guard);
                if(!prior)conditions.set(row.guard,{owner,...row});
                else if(prior.assignment!==row.assignment)conflicts.add(row.guard);
            }
        }
        if(!conditions)return original;
        const alternatives=[...conditions.values()].filter(row=>!conflicts.has(row.guard));
        if(key!==undefined&&conditions.size){
            const record={alternatives:alternatives.length,conflicts:conflicts.size,
                owners:alternatives.map(row=>row.owner)};
            const prior=sites.get(key);
            // Some instructions occur in split blocks; count the same site
            // just once, retaining the largest set emitted at any copy.
            if(!prior||prior.alternatives<record.alternatives||prior.conflicts<record.conflicts)sites.set(key,record);
        }
        if(!alternatives.length)return original;
        // A rejected proof must not silently become another specialization
        // merely because a different guard also matches this state.
        const clear=conflicts.size?`!(${[...conflicts].map(guard=>`(${guard})`).join(" || ")}) && `:"";
        return alternatives.map(row=>`if (${clear}(${row.guard})) { ${row.assignment} } else `).join("")+`{ ${original} }`;
    }
    function audit(){
        const byOwner=new Map(),multipleSites=[],conflictSites=[];
        for(const [site,row] of sites){
            if(row.alternatives>1)multipleSites.push(site);
            if(row.conflicts)conflictSites.push(site);
            for(const owner of new Set(row.owners))byOwner.set(owner,(byOwner.get(owner)??0)+1);
        }
        return {scope:"Emitted guarded memory sites only; not runtime coverage or proof of guard disjointness",
            sites:sites.size,multipleSites:multipleSites.length,conflictSites:conflictSites.length,
            byOwner:Object.fromEntries([...byOwner].sort()),conflictExamples:conflictSites.slice(0,24)};
    }
    return {lower,audit};
}
module.exports={createGuardedMemory};
