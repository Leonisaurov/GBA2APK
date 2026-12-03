"use strict";
const assert=require("node:assert/strict");
// Original pre-emission effect graph; names are explanatory only.
function graph({mmio=0x04000130, bits=10, invert=true, reverse=false, address=0x030018a2}={}) {
    return {
        mmio,bits,invert,address,
        nodes:{
            entry:[["read16","v",mmio],["reduce","n","v",bits,invert],
                ["read16","o",address-18],["write16",address-18,"n"],
                ["read8","d",address],["eq","o","n",reverse?"reset":"bypass",reverse?"bypass":"reset"]],
            bypass:[["jump","join"]],reset:[["write8",address+2,"d"],["jump","join"]],
            join:[["observe8",address+2]],
        },
    };
}
function evaluate(g,raw,prev,delay,count) {
    const mem=new Map([[g.address-18,prev],[g.address,delay],[g.address+2,count]]);
    const vars=new Map(), stores=[], trace=[];
    let node="entry";
    function read(a) { if(a===g.mmio)return raw; assert(mem.has(a));return mem.get(a); }
    while(node) {
        trace.push(node);
        const actions=g.nodes[node];
        node=null;
        for (const [op,a,b,c,d] of actions) switch(op) {
            case "read16": case "read8": vars.set(a,read(b)); break;
            case "reduce": vars.set(a, (d?~vars.get(b):vars.get(b))&((1<<c)-1)); break;
            case "write16": case "write8": {
                const width=op==="write16"?16:8;
                const value=vars.get(b)&((1<<width)-1);
                stores.push({address:a,width,value}); mem.set(a,value); break;
            }
            case "eq": node=vars.get(a)===vars.get(b)?c:d; break;
            case "jump": node=a; break;
            case "observe8": return {count:read(a),trace,stores};
            default: throw new Error("Unknown effect");
        }
    }
    throw new Error("No join");
}
function verify(g) {
    const first=g.nodes.entry[0], norm=g.nodes.entry[1], cmp=g.nodes.entry[5];
    // Require the physical halfword source and compare dependence on
    // the same normalized value that is stored as Held.
    if(first[0]!=="read16"||first[2]!==0x04000130||
       norm[0]!=="reduce"||norm[2]!==first[1]||norm[3]!==10||norm[4]!==true||
       cmp[2]!==norm[1]||g.nodes.entry[3][2]!==norm[1]) return false;
    for(const [raw,old,delay,count,wanted,expectedBranch] of [
        [0xfbfe,1,7,3,3,"bypass"], // same, upper six bits ignored
        [0x3bfd,1,7,3,7,"reset"],  // changed
        [0x03fd,1,0,9,0,"reset"],  // even zero delay is written on change
    ]) {
        const actual=evaluate(g,raw,old,delay,count);
        if(actual.trace.join(",")!=="entry,"+expectedBranch+",join"||actual.count!==wanted) return false;
        const writes=actual.stores.filter(s=>s.address===g.address+2);
        if(writes.length!==(expectedBranch==="bypass"?0:1)||writes.some(s=>s.width!==8))return false;
    }
    return true;
}
for(const address of [0x030018a2,0x030047fa]) {
    assert(verify(graph({address})));
    for(const bad of [{mmio:0x080000c4},{mmio:0x04000132},{bits:11},{invert:false},{reverse:true}])
        assert.equal(verify(graph({address,...bad})),false);
    const unrelated=graph({address}); unrelated.nodes.entry[5][2]="o";
    assert.equal(verify(unrelated),false);
}
console.log("PASS three count-join cases at two addresses; 12 invalid effects rejected");
