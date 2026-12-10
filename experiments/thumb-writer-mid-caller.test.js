"use strict";
const assert=require("node:assert/strict");
const {proveCaller}=require("./thumb-writer-mid-caller");
for(const base of [0x08000200,0x08000ab0]){
    const at=n=>base+n;
    const plan={entry:at(0),entries:[at(0)],site:at(20),writer:at(200),nodes:[
        {pc:at(0),op:"push",mask:0x130},{pc:at(2),op:"alloc",bytes:12},
        {pc:at(4),op:"saveOwner"},{pc:at(6),op:"selectOwnerByte",offset:23},
        {pc:at(8),op:"switch",targets:[at(14),at(26)],fallback:at(30)},
        {pc:at(14),op:"conditional",target:at(30)},{pc:at(16),op:"clobberR0"},
        {pc:at(18),op:"argument"},{pc:at(20),op:"call",target:at(200)},
        {pc:at(24),op:"branch",target:at(30)},{pc:at(26),op:"branch",target:at(30)},
        {pc:at(30),op:"free",bytes:12},{pc:at(32),op:"restoreRegs",mask:0x30},
        {pc:at(34),op:"restoreLink",reg:2},{pc:at(36),op:"return",reg:2}
    ]};
    const c=proveCaller(plan);
    assert(c);assert.equal(c.savedLink,at(24)|1);assert.deepEqual(c.globalRoots,[]);
    assert(c.requiresIndependentIngressClosure);
    const change=(pc,newNode)=>({...plan,nodes:plan.nodes.map(n=>n.pc===at(pc)?{pc:n.pc,...newNode}:n)});
    for(const mutant of [
        {...plan,entries:[at(0),at(18)]},
        change(0,{op:"clobberR0"}),
        change(2,{op:"alloc",bytes:14}),
        change(4,{op:"clobberR0"}),
        change(6,{op:"branch",target:at(8)}),
        change(8,{op:"switch",targets:[at(14),at(20)],fallback:at(30)}),
        change(8,{op:"switch",targets:[at(14),at(22)],fallback:at(30)}),
        change(8,{op:"switch",targets:[at(14),at(26)],fallback:at(100)}),
        change(8,{op:"switch",targets:[at(14),at(26)],fallback:at(24)}),
        change(14,{op:"conditional",target:at(20)}),
        change(16,{op:"branch",target:at(16)}),
        change(18,{op:"clobberR0"}),
        change(20,{op:"call",target:at(202)}),
        change(26,{op:"branch",target:at(24)}),
        change(30,{op:"free",bytes:8}),
        change(32,{op:"restoreRegs",mask:0x10}),
        change(34,{op:"restoreLink",reg:1}),
        change(36,{op:"return",reg:0}),
        {...plan,nodes:[...plan.nodes,{pc:at(22),op:"clobberR0"}]}
    ])assert.equal(proveCaller(mutant),null);
}
console.log("PASS: two relocated original caller graphs, 38 fail-closed controls");
