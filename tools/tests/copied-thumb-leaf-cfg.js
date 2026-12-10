"use strict";
const assert=require("node:assert/strict"),{classify}=require("../cpuset-bank-audit"),ROM=0x08000000;
for(const [start,dest,mask,tmp] of [[0x440,0x03000680,0x10,1],[0x782,0x02000906,0xa0,3]]){
    const b=Buffer.alloc(0x1000),h=(at,op)=>b.writeUInt16LE(op,start+at),
        branch=(at,to)=>h(at,0xe000|(((to-at-4)>>1)&2047)),base={source:ROM+start,dest,bytes:24},
        root=off=>(dest+off)|1,check=(...values)=>classify(b,{...base,entryPoints:values.map(root)},true);
    h(0,0xb500|mask);h(2,0x2800);h(4,0xd000);h(6,0x207a);
    h(8,0xbc00|mask);h(10,0xbc00|(1<<tmp));h(12,0x4700|(tmp<<3));
    h(16,0x4770);branch(18,0);
    for(const entries of [[0],[0,16],[18,0],[0,18]]){
        const got=check(...entries);
        assert.deepEqual(got.findings,[],"ordinary independent entry or branch back to prologue");
        assert.deepEqual(got.unresolved,[]);
    }
    const rejected=got=>{
        assert(got.findings.includes("entrada al interior de un marco Thumb"));
        assert.deepEqual(got.unresolved,[root(12)]);
    };
    rejected(check(0,10));                 // explicit root at POP of LR
    rejected(check(10,0));                 // independent of traversal order
    branch(18,8);rejected(check(0,18));    // sibling branch skips the PUSH and body
    branch(18,6);rejected(check(18,0));    // sibling branch enters before both POPs
}
console.log("PASS copied Thumb leaf CFG: eight legitimate layouts/entries, eight interior bypass rejections");
