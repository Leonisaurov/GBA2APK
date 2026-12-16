"use strict";

// This optional scheduler reserves attempts, never roots. It operates over
// the same accepted-block ceiling and calls the ordinary decoder verbatim.
exports.drain=function({queue,limit,phase,buildBlockTop,notePendingDirect,blocks,visited,discarded,keyAt,
    entryTarget,romU32,romLength,reserve,thumbProof,cpuSetProof,biosExtent}){
    const initialBlocks=blocks.length;
    const fifo=[new Map(),new Map()],stack=queue.map(item=>({item,
        proved:keyAt(item.addr,item.thumb)===entryTarget})).reverse();
    const selected=[],peak=[0,0],bios=[];
    const seen=key=>visited.has(key)||discarded.has(key);
    let quota=reserve,turn=0;
    // Only this exact veneer may carry trust across ARM to Thumb, and
    // it stays in the ordinary queue. No new mixed-mode priority edge.
    const TRUST_ONLY=-2,ROM=0x08000000;
    const halfAt=a=>!(a&1)&&a>=ROM+0xc0&&a+2<=ROM+thumbProof.erasedTail;
    const wordAt=a=>!(a&3)&&a>=ROM+0xc0&&a+4<=ROM+thumbProof.erasedTail;
    const h=a=>thumbProof.romU16(a-ROM);
    const sext=(n,bits)=>n<<(32-bits)>>(32-bits);
    const pair=at=>halfAt(at)&&halfAt(at+2)&&(h(at)&0xf800)===0xf000&&(h(at+2)&0xf800)===0xf800;
    function indexes(block,sites){
        const where=sites.map(site=>block.lines.findIndex(line=>line.startsWith("  /* 0x"+site.toString(16)+": ")));
        return where.every(i=>i>=0)?where:[];
    }
    function thumbQualification(e,from,block){
        const r=e.auditDirect,k=e.auditRoute?.kind;
        if(!e.thumb||!r||r.from!==from||!halfAt(e.addr))return -1;
        const entry=h(e.addr);
        // A branch to a standalone low half or dangling high half can
        // exist; neither case is in the reservable direct-entry subset.
        if((entry&0xf800)===0xf800||(entry&0xf800)===0xf000&&!pair(e.addr))return -1;
        const at=r.site;
        if(!(from&1)){
            const load=at-4;
            if(k!=="pc-derived"||e.auditRoute.condition!==14||!wordAt(load)||!wordAt(at))return -1;
            const [l,b]=indexes(block,[load,at]);
            if(l===undefined||b!==l+3||romU32(at-ROM)!==0xe12fff1c)return -1;
            const op=romU32(load-ROM);
            if(((op&0xfffff000)>>>0)!==0xe59fc000)return -1;
            const pool=load+8+(op&4095);
            if(!wordAt(pool)||pool<at+4||e.addr<=at+3&&e.addr+2>load||
               e.addr<pool+4&&e.addr+2>pool||romU32(pool-ROM)!==keyAt(e.addr,true))return -1;
            return TRUST_ONLY;
        }
        const [line]=indexes(block,[at]);
        if(line===undefined||!halfAt(at))return -1;
        const op=h(at),cond=op>>>8&15,paired=pair(at);
        const blTarget=paired?at+4+(sext(op&2047,11)<<12)+((h(at+2)&2047)<<1):null;
        if(k==="thumb-link-continuation"){
            if(!thumbProof.returns||!paired||!e.directThumbReturn||e.addr!==at+4||
               !halfAt(blTarget)||blTarget===at+2||
               !block.succs.some(s=>s.thumb&&s.addr===blTarget&&s.auditDirect?.from===from&&
                   s.auditDirect.site===at&&s.auditRoute?.kind==="encoded-target"))return -1;
            const call=block.lines[line+1]?.trim();
            return call===`R[14] = ${e.addr|1}u; R[15] = 0x${blTarget.toString(16).padStart(8,"0")}; return;`?1:-1;
        }
        if(k!=="encoded-target")return -1;
        let expected;
        if(paired)expected=blTarget;
        else if((op&0xf800)===0xe000)expected=at+4+2*sext(op&2047,11);
        else if((op&0xf000)===0xd000&&cond<14&&cond===e.auditRoute.condition)expected=at+4+2*sext(op&255,8);
        return e.addr===expected?0:-1;
    }
    function qualify(e,from,block){
        if(cpuSetProof&&e.biosContinuation){
            const witness=cpuSetProof(block,e,romU32,biosExtent);
            if(witness){
                if(bios.length<32)bios.push({from,to:e.addr,...witness});
                return TRUST_ONLY;
            }
            return -1;
        }
        if(thumbProof&&e.thumb)return thumbQualification(e,from,block);
        const r=e.auditDirect, k=e.auditRoute?.kind;
        if(!r||r.from!==from||(from&1)||e.thumb||(r.site&3))return -1;
        const off=r.site-0x08000000;
        if(off<0xc0||off+4>romLength)return -1;
        const op=romU32(off),cond=op>>>28;
        if(cond===15||(op&0x0e000000)!==0x0a000000)return -1;
        if(k==="encoded-target"&&e.addr===r.site+8+((op<<8)>>6))return 0;
        if(k==="link-continuation"&&(op&0x01000000)&&e.addr===r.site+4)return 1;
        return -1;
    }
    function offer(edge,from,lane){
        const key=keyAt(edge.addr,edge.thumb), f=fifo[lane];
        if(seen(key)||fifo[0].has(key)||fifo[1].has(key)||f.size>=reserve)return;
        f.set(key,{item:edge,proved:true,from,lane});
        peak[lane]=Math.max(peak[lane],f.size);
    }
    function pick(){
        if(quota>0&&blocks.length>=limit-reserve){
            for(const index of [turn,turn^1]){
                const lane=fifo[index];
                for(const [key] of lane)if(seen(key))lane.delete(key);
                const first=lane.values().next().value;
                if(!first)continue;
                turn=index^1;quota--;
                return {...first,promoted:true};
            }
        }
        // Do not filter old discarded keys here: the legacy decoder can
        // retry certain size rejects when a stronger predecessor appears.
        return stack.pop()??null;
    }
    while(blocks.length<limit){
        const next=pick();if(!next)break;
        const s=next.item,key=keyAt(s.addr,s.thumb), before=blocks.length,local=[];
        fifo[0].delete(key);fifo[1].delete(key);
        buildBlockTop(s.addr,s.thumb,local,s.auditRoot,s.rootedSwitchRoot);
        const admitted=blocks.length>before;
        if(next.promoted)selected.push({key,from:next.from,site:s.auditDirect.site,
            kind:s.thumb?(next.lane===0?"thumb-encoded-target":"thumb-potential-link-return"):
                next.lane===0?"encoded-target":"potential-link-return",admitted});
        const lanes=local.map(e=>next.proved&&admitted?qualify(e,key,blocks[before]):-1);
        for(let i=local.length-1;i>=0;i--)stack.push({item:local[i],proved:lanes[i]>=0||lanes[i]===TRUST_ONLY});
        for(let i=0;i<local.length;i++)if(lanes[i]>=0)offer(local[i],key,lanes[i]);
    }
    notePendingDirect(stack.map(x=>x.item),phase,limit);
    // Unattempted entries are not necessarily counterfactual displacements;
    // measure gained/lost keys by comparing actual builds outside this pass.
    const unattempted=[];
    if(blocks.length>=limit)
        for(const x of stack)if(x.proved&&!seen(keyAt(x.item.addr,x.item.thumb))&&unattempted.length<32){
            const k=keyAt(x.item.addr,x.item.thumb);
            if(!unattempted.includes(k))unattempted.push(k);
        }
    return {initialBlocks,usedBlocks:blocks.length,limit,reservedAttempts:reserve,peak,selected,
        pendingCertifiedSampleAtLimit:unattempted,counterfactualDisplacements:null,
        ...(cpuSetProof?{potentialCpuSetContinuations:bios}:{})};
};
