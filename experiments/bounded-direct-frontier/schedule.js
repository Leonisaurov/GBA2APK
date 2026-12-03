"use strict";

// Synthetic model only. A key includes ISA; a receipt is trusted only when
// attached to a block reached from an existing certified root by receipts.
function schedule({graph, roots, limit, fairness = false}) {
    const reserve=fairness?Math.min(32,Math.floor(limit/8)):0;
    const pending=[...roots].reverse().map(key=>({key,certified:true}));
    const direct=new Map(),continuation=new Map();
    const attempted=new Set(),emitted=new Set(),log=[];
    const stats={reserve,maxDirect:0,maxContinuation:0,promoted:0,discarded:0};
    const filter=(e)=>e.verified&&(e.kind==="direct"||e.kind==="link-continuation");
    let attemptsLeft=reserve,turn=0;
    function add(e,parent){
        const key=e.to;
        if(!reserve||attempted.has(key)||direct.has(key)||continuation.has(key))return;
        const lane=e.kind==="direct"?direct:continuation;
        // Oldest promises stay reserved, even under a wide/deep fanout.
        if(lane.size>=reserve)return;
        lane.set(key,{key,certified:true,from:parent,kind:e.kind});
        stats.maxDirect=Math.max(stats.maxDirect,direct.size);
        stats.maxContinuation=Math.max(stats.maxContinuation,continuation.size);
    }
    function removeOldest(lane){
        const e=lane.values().next().value;
        if(e!==undefined)lane.delete(e.key);
        return e??null;
    }
    function take(){
        if(emitted.size>=limit-reserve&&attemptsLeft&&(direct.size||continuation.size)){
            const [a,b]=turn?[continuation,direct]:[direct,continuation];
            const chosen=removeOldest(a)??removeOldest(b);
            if(chosen!==null){
                turn=chosen.kind==="direct"?1:0;
                attemptsLeft--;
                stats.promoted++;
                return {...chosen,promoted:true};
            }
        }
        let x;
        while((x=pending.pop())!==undefined&&attempted.has(x.key)){}
        return x??null;
    }
    while(emitted.size<limit){
        const item=take();if(item===null)break;
        const {key,certified,promoted=false}=item;
        attempted.add(key);direct.delete(key);continuation.delete(key);
        const b=graph[key];
        if(!b||b.reject){
            log.push({key,certified,promoted,discarded:true});
            stats.discarded++;
            continue; // The real scheduler caps admitted blocks, not attempts.
        }
        emitted.add(key);
        log.push({key,certified,promoted,from:item.from,kind:item.kind});
        for(let i=b.edges.length-1;i>=0;i--){
            const e=b.edges[i];
            if(!attempted.has(e.to))pending.push({key:e.to,certified:certified&&filter(e),from:key,kind:e.kind});
        }
        if(certified)
            for(const e of b.edges)if(filter(e))add(e,key);
    }
    return {emitted:[...emitted],log,stats};
}
module.exports=schedule;
