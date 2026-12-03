"use strict";

// This optional scheduler reserves attempts, never roots. It operates over
// the same accepted-block ceiling and calls the ordinary decoder verbatim.
exports.drain=function({queue,limit,phase,buildBlockTop,notePendingDirect,blocks,visited,discarded,keyAt,
    entryTarget,romU32,romLength,reserve}){
    const initialBlocks=blocks.length;
    const fifo=[new Map(),new Map()],stack=queue.map(item=>({item,
        proved:keyAt(item.addr,item.thumb)===entryTarget})).reverse();
    const selected=[],peak=[0,0];
    const seen=key=>visited.has(key)||discarded.has(key);
    let quota=reserve,turn=0;
    function qualify(e,from){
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
            kind:next.lane===0?"encoded-target":"potential-link-return",admitted});
        const lanes=local.map(e=>next.proved&&admitted?qualify(e,key):-1);
        for(let i=local.length-1;i>=0;i--)stack.push({item:local[i],proved:lanes[i]>=0});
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
        pendingCertifiedSampleAtLimit:unattempted,counterfactualDisplacements:null};
};
