"use strict";
const assert=require("node:assert/strict"), {inspect}=require("../thumb-literal-base-dominance");
const ROM=0x08000000;
function fixture(rel=0){
    const rom=Buffer.alloc(0x800);
    const p=x=>ROM+rel+x, put=(x,v)=>rom.writeUInt16LE(v,rel+x);
    const branch=(x,to)=>put(x,0xe000|((to-x-4)>>1&2047));
    const beq=(x,to)=>put(x,0xd000|((to-x-4)>>1&255));
    const edge=(site,to,kind="encoded")=>({site:p(site),to:p(to),kind,provenance:"authenticated-native-edge"});
    const block=(sites,edges)=>({start:p(sites[0]),sites:sites.map(p),edges,provenance:"emitted-decoder-sites"});
    // LDR r0, [pc,#0xfc], and carry that definition through the loop.
    put(0x100,0x483f);branch(0x102,0x110);
    put(0x110,0x0089); // LSL r1,r1,#2; index bounds not proved
    put(0x112,0x5a42); // LDRH r2,[r0,r1]
    put(0x114,0x46c0);
    beq(0x116,0x110);put(0x118,0x4770);
    branch(0x120,0x110); // separately enterable path only if explicitly rooted
    rom.writeUInt32LE(p(0x300),rel+0x200);
    const cfg={complete:true,roots:[p(0x100)],blocks:[
        block([0x100,0x102],[edge(0x102,0x110)]),
        block([0x110,0x112],[edge(0x112,0x114,"split")]),
        block([0x114,0x116],[edge(0x116,0x110),edge(0x116,0x118,"fallthrough")]),
        block([0x118],[]),block([0x120],[edge(0x120,0x110)]),
    ]};
    return {rom,p,put,cfg};
}
for(const rel of [0,0x180]){
    const run=(mutate,reason)=>{
        const f=fixture(rel);mutate(f);
        assert.deepEqual(inspect(f.rom,f.cfg,f.p(0x112)),{ok:false,reason,admitted:false});
    };
    const {rom,cfg,p}=fixture(rel);
    assert.deepEqual(inspect(rom,cfg,p(0x112)),{ok:true,admitted:false,
        scope:"literal base within caller-asserted closed Thumb slice only",
        loadPc:p(0x112),base:0,index:1,pc:p(0x100),pool:p(0x200),value:p(0x300)});
    run(({put})=>put(0x114,0x2000),"base-not-dominated");
    run(({p,cfg})=>cfg.roots.push(p(0x120)),"base-not-dominated");
    run(({cfg})=>cfg.complete=false,"incomplete-input");
    run(({cfg})=>cfg.blocks[2].edges.pop(),"native-edge-mismatch");
    run(({cfg,p})=>cfg.blocks[2].edges[0].to=p(0x112),"native-edge-mismatch");
    run(({cfg})=>cfg.blocks.splice(3,1),"incomplete-edges");
    run(({cfg})=>delete cfg.blocks[2].edges[0].provenance,"native-edge-mismatch");
    run(({put})=>put(0x114,0x4700),"unsupported-opcode");
    run(({put})=>put(0x112,0x5a02),"ambiguous-base-register");
    run(({put})=>put(0x112,0x5a40),"base-not-dominated"); // LDRH clobbers r0 for next iteration
}
console.log("Two relocated Thumb CFGs prove a single literal base; 20 mutants refused; diagnostic only");
