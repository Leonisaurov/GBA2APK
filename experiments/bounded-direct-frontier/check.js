"use strict";
const a=require("node:assert/strict"),schedule=require("./schedule");
const E=(to,kind="direct",verified=true)=>({to,kind,verified});
const N=(...edges)=>({edges});
function chain(g,p,n){
    for(let i=0;i<n;i++)g[p+i]=N(...(i+1<n?[E(p+(i+1))]:[]));
}
const graph={"boot:A":N(E("deep0"),E("companion:T"),E("caller-resume:T","link-continuation"),
    E("speculative:T","direct",false),E("0x08001200:A"),E("0x08001200:T")),
    "companion:T":N(),"caller-resume:T":N(),"speculative:T":N(),
    "0x08001200:A":N(),"0x08001200:T":N()};
chain(graph,"deep",80);
const opts={graph,roots:["boot:A"],limit:40};
const lifo=schedule(opts),fair=schedule({...opts,fairness:true});
a.equal(lifo.emitted.length,40);a.equal(fair.emitted.length,40);
a.equal(lifo.emitted.includes("companion:T"),false);
a.equal(lifo.emitted.includes("caller-resume:T"),false);
a.ok(fair.emitted.includes("companion:T")&&fair.emitted.includes("caller-resume:T"));
a.ok(fair.emitted.includes("0x08001200:A")&&fair.emitted.includes("0x08001200:T"),
    "must keep same physical address in both mode keys");
a.equal(fair.emitted.includes("speculative:T"),false);
a.deepEqual(fair.emitted.slice(0,35),lifo.emitted.slice(0,35));
a.ok(fair.stats.promoted<=5&&fair.stats.maxDirect<=5&&fair.stats.maxContinuation<=5);
a.ok(fair.log.filter(x=>x.promoted).every(x=>x.certified&&graph[x.from].edges
    .some(e=>e.to===x.key&&e.verified)));
console.log(JSON.stringify({gained:fair.emitted.filter(k=>!lifo.emitted.includes(k)),
    displaced:lifo.emitted.filter(k=>!fair.emitted.includes(k))}));
console.log("PASS deep direct chain: same 35-block prefix; admitted sibling, potential continuation, ARM and Thumb variants under same cap");

const guard={"root:A":N(E("untrusted","computed",false),E("blocked:T"),E("genuine:T","link-continuation")),
    "untrusted":N(E("long0"),E("tainted:T")),"tainted:T":N(),
    "genuine:T":N(E("second-known:A")),"second-known:A":N(),"blocked:T":{reject:true}};
chain(guard,"long",100);
const checked=schedule({graph:guard,roots:["root:A"],limit:32,fairness:true});
a.equal(checked.emitted.length,32);
a.ok(checked.emitted.includes("genuine:T")&&checked.emitted.includes("second-known:A"));
a.ok(!checked.emitted.includes("tainted:T"));
a.equal(checked.log.filter(x=>x.key==="blocked:T"&&x.promoted&&x.discarded).length,1);
a.ok(checked.stats.promoted<=4);
console.log("PASS rejected entry consumes one reservation attempt, not emitted capacity; untrusted parent cannot promote its child");

const small={graph:{A:N(E("B"),E("C","link-continuation")),B:N(),C:N()},roots:["A"],limit:40};
a.deepEqual(schedule(small).log,schedule({...small,fairness:true}).log);
console.log("PASS under-budget case follows identical LIFO order");

const bad="0x08004340:T",good="0x08004340:A",orphan="unlinked:T";
const dupGraph={R:N(E("repeat0"),...Array.from({length:256},()=>E(bad)),E(good)),
    [bad]:{reject:true},[good]:N(),[orphan]:N(E("from-unlinked:A")),"from-unlinked:A":N()};
chain(dupGraph,"repeat",101);
for(let i=0;i<101;i++)dupGraph["repeat"+i].edges.push(...Array.from({length:32},()=>E(bad)));
const dup=schedule({graph:dupGraph,roots:["R"],limit:36,fairness:true});
a.equal(dup.emitted.length,36);
a.equal(dup.log.filter(x=>x.key===bad).length,1);
a.equal(dup.log.filter(x=>x.key===good).length,1);
a.ok(dup.emitted.includes(good));
a.ok(!dup.log.some(x=>x.key===orphan||x.key==="from-unlinked:A"));
a.ok(dup.stats.promoted<=4&&dup.stats.maxDirect<=4&&dup.stats.maxContinuation<=4);
console.log("PASS adversarial repeated edges: one wrong-mode discard, one ordinary correct-mode admission; no disconnected root");

function phasePass(fairness){
    const irq=schedule({graph:{I:N(E("irq-path:T")),"irq-path:T":N()},roots:["I"],limit:2});
    const reloc=schedule({graph:{Q:N(E("reloc-path:A")),"reloc-path:A":N()},roots:["Q"],limit:2});
    // The model receives only phase A's remaining cap; previous dispatch
    // reservations are not stored in, or donated to, either fair lane.
    const main=schedule({...opts,limit:44-irq.emitted.length-reloc.emitted.length,fairness});
    return {irq:irq.emitted,reloc:reloc.emitted,main};
}
const basePhases=phasePass(false),fairPhases=phasePass(true);
a.deepEqual(fairPhases.irq,basePhases.irq);
a.deepEqual(fairPhases.reloc,basePhases.reloc);
a.equal(fairPhases.main.emitted.length,40);
console.log("PASS existing IRQ/relocation allocations remain identical and are not part of the fair lanes");
