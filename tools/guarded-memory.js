"use strict";

// Central composition for resource proofs which replace a memory operation.
// Providers describe when the original operation may be specialized and
// the exact register/writeback effects. None gets a generic cart reader.
function createGuardedMemory(){
    const sites=new Map();
    function remember(key,record){
        if(key===undefined)return;
        const prior=sites.get(key);
        // The same site can occur in split blocks. Count it only once.
        if(!prior||prior.alternatives<record.alternatives||prior.conflicts<record.conflicts||
            (record.structural&&!prior.structural))sites.set(key,record);
    }
    const ROM=0x08000000,MAX_LENGTH=0x2000000,MAX_CELLS=256;
    const hex=n=>"0x"+(n>>>0).toString(16);
    const reg=n=>Number.isInteger(n)&&n>=0&&n<=14;
    const operations={
        1:["rb","readProvedCartByte"],
        2:["ldrh","readProvedCartHalf"],
        4:["rw","readProvedCartWord"],
    };

    // Optional narrow path for an exact, unsigned, single-register load.
    // The compiler supplies the operand from the already-decoded instruction.
    // Providers supply each complete immutable cell and its backing value,
    // never a Java predicate/effect. Mirror cells explicitly name their
    // matching canonical byte; disagreeing owners of that cell are refused. This does NOT discover cartridge ownership
    // or validate that a caller's claimed backing came from an immutable bank.
    function lowerCells(original,choices,key,site){
        const reject=()=>{remember(key,{alternatives:0,conflicts:0,owners:[],structural:true,rejected:true});return original;};
        const {width,dst,base,index,offset=0,romLength}=site??{};
        if(![1,2,4].includes(width)||!reg(dst)||!reg(base)||(index!==undefined&&!reg(index))||
            !Number.isSafeInteger(offset)||offset<0||offset>4095||
            !Number.isInteger(romLength)||romLength<0xc0||romLength>MAX_LENGTH||!Array.isArray(choices)||choices.length>MAX_CELLS)return reject();
        const addr=`R[${base}]`+(index===undefined?"":`+R[${index}]`)+(offset?`+${offset}`:"");
        const [raw,read]=operations[width],rd=`R[${dst}]`;
        // Accept only the canonical unsigned read, in the compiler's IR
        // or already lowered Java form. Never compose over a prior effect,
        // another operand, signed access, register writeback or PC write.
        const compact=typeof original==="string"?original.replace(/\s+/g,""):"";
        const operands=offset||index!==undefined?[addr,`(${addr})`]:[addr,`(${addr})`,`${addr}+0`,`(${addr}+0)`];
        const exact=operands.some(e=>compact===`${rd}=g.${raw}(${e});`||compact===`${rd}=gba_${raw}(${e});`||
            (width!==4&&(compact===`${rd}=(uint32_t)gba_${raw}(${e});`||
                compact===`${rd}=(int)g.${raw}(${e});`)));
        if(!exact)return reject();

        const byAddress=new Map(), physical=new Map(), conflicts=new Set();let n=0;
        for(const option of choices){
            if(!Array.isArray(option)||option.length!==2)return reject();
            const [namespace,rows]=option;
            if(Array.isArray(rows)&&rows.length>MAX_CELLS)return reject();
            for(const row of Array.isArray(rows)?rows:[rows]){
                if(row===null||row===undefined)continue;
                if(++n>MAX_CELLS||typeof namespace!=="string"||!namespace.trim()||
                    !row.cell||row.guard!==undefined||row.assignment!==undefined)return reject();
                const {address,width:claimWidth,backing,canonical}=row.cell;
                if(!Number.isSafeInteger(address)||claimWidth!==width||(address&(width-1))||
                    address<ROM+0xc0||address>0x0d000000-width||
                    !Number.isSafeInteger(backing)||backing<0||backing>=2**(8*width))return reject();
                const mirrored=address>=0x0a000000, source=ROM+(address&0x1ffffff);
                if(source<ROM+0xc0||source>ROM+romLength-width||
                    (mirrored?canonical!==source:canonical!==undefined&&canonical!==source))return reject();
                const known=physical.get(source);
                if(known===undefined)physical.set(source,backing);
                else if(known!==backing)conflicts.add(source);
                const prior=byAddress.get(address);
                if(!prior)byAddress.set(address,{backing,source,mirrored,owners:new Set([namespace])});
                else prior.owners.add(namespace);
            }
        }
        if(!byAddress.size)return original;
        const admitted=[...byAddress].filter(([,cell])=>!conflicts.has(cell.source)).sort((a,b)=>a[0]-b[0]);
        const owners=[...new Set(admitted.flatMap(([,cell])=>[...cell.owners]))].sort();
        remember(key,{alternatives:admitted.length,conflicts:byAddress.size-admitted.length,owners,structural:true});
        if(!admitted.length)return original;
        const cases=admitted.map(([a,c])=>`case ${hex(a)}: ${rd}=g.${c.mirrored?
            `readProvedCartMirror(${addr},${hex(c.source)},${width},${hex(c.backing)})`:
            `${read}(${addr},${hex(c.backing)})`}; break;`);
        return `switch(${addr}){ ${cases.join(" ")} default: { ${original} } }`;
    }

    function lower(original,choices,key,cellSite){
        if(original===null||original===undefined)return original;
        if(cellSite!==undefined)return lowerCells(original,choices,key,cellSite);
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
            remember(key,record);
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
        const structural=[...sites.values()].filter(row=>row.structural);
        return {scope:"Emitted guarded memory sites only; not runtime coverage or proof of guard disjointness",
            sites:sites.size,multipleSites:multipleSites.length,conflictSites:conflictSites.length,
            byOwner:Object.fromEntries([...byOwner].sort()),conflictExamples:conflictSites.slice(0,24),
            ...(structural.length?{structuralSites:structural.length,
                rejectedStructuralSites:structural.filter(row=>row.rejected).length}:{})};
    }
    return {lower,audit};
}
module.exports={createGuardedMemory};
