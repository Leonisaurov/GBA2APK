"use strict";
const assert=require("node:assert/strict");
const {planCorridor,simulateCorridor}=require("./thumb-writer-edge-corridor");
for(const base of [0x08000501,0x08004501]){
    const addr=x=>base+x;
    const edges=[
        {kind:"prologue",from:addr(0),site:addr(8),to:addr(12)},
        {kind:"table",from:addr(12),site:addr(22),to:addr(40),index:7},
        {kind:"case",from:addr(40),site:addr(44),to:addr(60)},
        {kind:"link",from:addr(60),site:addr(62),to:addr(100),link:addr(66)}
    ];
    const ordinaryKeys=new Set([...edges.map(e=>e.from),addr(66),addr(100),addr(160)]);
    const typedEdges=new Map(edges.map(e=>[e.from,[{...e}]]));
    typedEdges.set(addr(160),[{kind:"unresolved",from:addr(160)}]);
    const plan=planCorridor({edges,ordinaryKeys,typedEdges});
    assert(plan);
    assert.equal(plan.fallback,"original");assert.deepEqual(plan.globalRoots,[]);
    const state=i=>({owner:0x030006ac,r4:0x030006ac,r0:0x030006ac,
        sp:0x030078d8,savedFrame:0x030078d8,savedOwner:0x030006ac,
        boundaryOpen:false,epoch:1,serial:10+i,lifetime:9,lr:edges[3].link});
    function invoke(engine,list){
        const trace=[], admitted=[];
        for(const [edge,s] of list){
            if(edge===null){engine.invalidate();continue;}
            const result=engine.advance(edge,s,()=>{
                trace.push(edge.to);
                return edge.to;
            });
            assert.equal(result.value,edge.to);
            admitted.push(result.admitted);
        }
        assert.deepEqual(trace,list.filter(([e])=>e!==null).map(([e])=>e.to));
        return admitted;
    }
    const chain=edges.map((e,i)=>[e,state(i)]);
    const once=simulateCorridor(plan);
    assert.deepEqual(invoke(once,chain),[false,false,false,true]);
    assert.deepEqual(invoke(once,[chain[3]]),[false]);
    assert.deepEqual(invoke(once,chain),[false,false,false,true]);
    const throws=simulateCorridor(plan);
    invoke(throws,chain.slice(0,2));
    assert.throws(()=>throws.advance(...chain[2],()=>{throw Error("normal exception");}),/normal exception/);
    assert.deepEqual(invoke(throws,[chain[3]]),[false]);
    const mutate=(at,fn)=>chain.map((x,i)=>i===at?fn(...x):x);
    for(const sequence of [
        chain.slice(1),chain.slice(2),chain.slice(3),
        [chain[0],chain[2],chain[3]],
        [chain[0],chain[1],[{kind:"unknown",to:addr(160)},state(2)],chain[2],chain[3]],
        [chain[0],chain[1],chain[2],[null],chain[3]],
        mutate(0,(e,s)=>[e,{...s,savedFrame:s.sp+4}]),
        mutate(0,(e,s)=>[e,{...s,savedOwner:s.owner+4}]),
        mutate(0,(e,s)=>[e,{...s,sp:0x04000000,savedFrame:0x04000000}]),
        mutate(1,(e,s)=>[{...e,index:8},s]),
        mutate(1,(e,s)=>[{...e,from:addr(160)},s]),
        mutate(1,(e,s)=>[{...e,site:e.site+2},s]),
        mutate(1,(e,s)=>[{...e,to:edges[2].to},s]),
        mutate(2,(e,s)=>[e,{...s,serial:s.serial+1}]),
        mutate(2,(e,s)=>[e,{...s,epoch:s.epoch+1}]),
        mutate(2,(e,s)=>[e,{...s,lifetime:s.lifetime+1}]), // same-address ABA
        mutate(2,(e,s)=>[e,{...s,sp:s.sp+4}]),
        mutate(2,(e,s)=>[e,{...s,r4:s.r4+4}]),
        mutate(3,(e,s)=>[e,{...s,lr:e.link+2}]),
        mutate(3,(e,s)=>[e,{...s,r0:s.r0+4}]),
        mutate(3,(e,s)=>[e,{...s,boundaryOpen:true}])
    ])assert(!invoke(simulateCorridor(plan),sequence).some(Boolean));
    assert.equal(planCorridor({edges,typedEdges,ordinaryKeys:new Set([...ordinaryKeys].filter(k=>k!==addr(100)))}),null);
    assert.equal(planCorridor({edges,typedEdges,ordinaryKeys:new Set([...ordinaryKeys].filter(k=>k!==addr(66)))}),null);
    assert.equal(planCorridor({edges:edges.map((e,i)=>i===3?{...e,site:e.site+2}:e),ordinaryKeys,typedEdges}),null);
    assert.equal(planCorridor({edges,ordinaryKeys,typedEdges:new Map([...typedEdges].filter(([k])=>k!==edges[1].from))}),null);
}
console.log("PASS: two original corridor relocations; 42 fallback traces, 8 static refusals and replay control");
