"use strict";
const assert=require("node:assert/strict");
const {proveTransferEntry}=require("../aot-transfer-dominance");
const request={entry:0x110,end:0x114,selector:"r2",limit:4};
const edge=(to,outcome)=>outcome===undefined?{to}:{to,outcome};
const block=(start,end,edges=[],extra={})=>({start,end,edges,preservesSelector:true,...extra});
const guard={selector:"r2",limit:4,op:"unsigned-lt"};
const fixture=()=>({complete:true,roots:[0x100],blocks:[
    block(0x100,0x104,[edge(0x108,"pass"),edge(0x118,"fail")],{guard}),
    block(0x108,0x10a,[edge(0x110)]),
    block(0x110,0x114),
    block(0x118,0x11a)
]});
function check(change,expected){
    const cfg=fixture();
    change(cfg);
    const result=proveTransferEntry(cfg,request);
    if(expected===true)assert.equal(result.ok,true,result.reason);
    else assert.deepEqual(result,{ok:false,reason:expected});
}
check(()=>{},true);
check(x=>{x.blocks[1].edges.push(edge(0x108));},true);
check(x=>{x.blocks[1].edges=[edge(0x10c)];x.blocks.push(block(0x10c,0x10e,[edge(0x110)]));},true);
check(x=>{x.blocks[3].edges=[edge(0x10c)];x.blocks.push(block(0x10c,0x10e,[edge(0x110,"pass"),edge(0x11c,"fail")],{guard,preservesSelector:false}),block(0x11c,0x11e));},true);
check(x=>{x.complete=false;},"incomplete-graph");
check(x=>{x.roots.push(0x110);},"unchecked-transfer");
check(x=>{x.roots.push(0x112);},"invalid-root");
check(x=>{x.blocks[1].edges.push(edge(0x112));},"missing-or-interior-edge");
check(x=>{x.blocks[1].edges.push(edge(0x120));},"missing-or-interior-edge");
check(x=>{x.blocks[3].edges.push(edge(0x108));},"unchecked-transfer");
check(x=>{x.blocks[1].preservesSelector=false;},"unchecked-transfer");
check(x=>{x.blocks[2].preservesSelector=false;},"transfer-clobbers-selector");
check(x=>{x.blocks[1].edges=[];},"unreachable-transfer");
check(x=>{x.blocks[0].guard={...guard,op:"signed-lt"};},"unproved-guard-edges");
check(x=>{x.blocks[0].guard={...guard,selector:"r3"};},"unproved-guard-edges");
check(x=>{x.blocks[0].guard={...guard,limit:5};},"unproved-guard-edges");
check(x=>{x.blocks[0].edges[1].outcome="pass";},"unproved-guard-edges");
check(x=>{x.blocks[0].edges[1].to=0x108;},"unproved-guard-edges");
check(x=>{x.blocks[1].edges[0].outcome="pass";},"unproved-guard-edges");
check(x=>{x.blocks[2].end=0x112;x.blocks.push(block(0x112,0x114));},"transfer-not-indivisible");
check(x=>{x.blocks.push(block(0x112,0x116));},"overlapping-block");
check(x=>{delete x.blocks[1].preservesSelector;},"invalid-block");
console.log("Selector-entry proof: 4 accepts, 18 fail-closed cases.");
