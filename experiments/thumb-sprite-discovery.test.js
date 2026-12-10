"use strict";
const assert=require("node:assert/strict");
const fs=require("node:fs");
const {analyze}=require("./thumb-sprite-discovery");
const b=fs.readFileSync(process.argv[2]), listing=fs.readFileSync(process.argv[3],"utf8");
const symbols={};
for(const line of listing.trim().split("\n")) {
    const m=/^([0-9a-f]+) +[A-Za-z] +([a-zA-Z][a-zA-Z0-9]*)$/.exec(line);
    if(m)symbols[m[2]]=parseInt(m[1],16);
}
const c=analyze(b,symbols);assert(c);
assert.equal(c.kind,"retained-sprite-candidate/v1");
assert.equal(c.sourceStore,symbols.sourceStore);
assert.equal(c.dispatcherCall,symbols.dispatcherCall);
assert.equal(c.writerSavedLink,(symbols.writerCaller+6)|1);
assert.equal(c.dispatchLink,(symbols.spriteSkip)|1);
assert.equal(c.phase0Edge,symbols.phaseZero);
assert.equal(c.target,symbols.callback|1);
assert.equal(c.sprite.count,symbols.spriteCount);
assert.equal(c.sprite.stride,symbols.spriteStride);
assert.equal(c.task.count,symbols.taskCount);
assert.equal(c.task.stride,symbols.taskStride);
assert.equal(c.owner.taskId,30);
assert.equal(c.owner.spritePtr,44);
assert.deepEqual(c.globalRoots,[]);
assert(c.requiresIndependentScopeClosure);
const addLayout=c.sprite.count===21;
const cv=addLayout?"clear":"preserve";
assert.deepEqual(c.writerOwnerCopy,{operation:addLayout?"addimm3":"lsl",destination:4,source:0,
    flags:{N:"result-bit31",Z:"result-is-zero",C:cv,V:cv}});
assert(Object.isFrozen(c.writerOwnerCopy.flags));
if(addLayout){
    assert.deepEqual(c.writerHelperPrep,{
        rowRead:{at:symbols.writerHelperRead,operation:"load",destination:0,base:4,offset:44,width:4,flags:"preserve"},
        argument:{at:symbols.writerHelperArg,operation:"mov",destination:1,value:137,
            flags:{N:"result-bit31",Z:"result-is-zero",C:"preserve",V:"preserve"}}
    });
    assert(Object.isFrozen(c.writerHelperPrep.argument.flags));
    const h=c.writerRowHelper;
    assert.deepEqual(h.accesses,[
        {at:symbols.helperFirstStore,offset:19,width:1,write:true},
        {at:symbols.helperLoad,offset:33,width:1,write:false},
        {at:symbols.helperSecondStore,offset:33,width:1,write:true}
    ]);
    assert.deepEqual(h.operations[0].flags,{N:"result-bit31",Z:"result-is-zero",C:"unsigned-carry",V:"signed-overflow"});
    assert.deepEqual(h.operations.find(x=>x.instruction[0]==="neg").flags,{N:"result-bit31",Z:"result-is-zero",C:"no-unsigned-borrow",V:"signed-overflow"});
    assert.deepEqual(h.operations.find(x=>x.instruction[0]==="lsl").flags,{N:"result-bit31",Z:"result-is-zero",C:"last-bit-shifted-out",V:"preserve"});
    assert.equal(h.operations.at(-1).flags,null);
    assert(Object.isFrozen(h.operations[0].instruction));
    const r=c.writerRowReset;
    assert.equal(c.writerContinuation,symbols.resetFirstOwner|1);
    assert.deepEqual(r.accesses,[
        {at:symbols.resetFirstStore,offset:24,width:2,write:true},
        {at:symbols.resetSecondStore,offset:50,width:2,write:true}
    ]);
    assert.deepEqual(r.operations[0].instruction,["load",0,4,44]);
    assert.equal(r.operations[0].flags,null);
    assert.deepEqual(r.operations[1].flags,{N:"result-bit31",Z:"result-is-zero",C:"preserve",V:"preserve"});
    assert.equal(r.operations.at(-1).flags,null);
    for(const [p,word] of [
        [symbols.resetFirstOwner,0x6b20], // different owner slot
        [symbols.resetFirstValue,0x2207], // unrelated register
        [symbols.resetFirstStore,0x8311], // scalar used as address
        [symbols.resetFirstStore,0x8001|(7<<6)], // callback bytes 14..15
        [symbols.resetFirstStore,0x8001|(14<<6)], // active byte 29 included
        [symbols.resetFirstStore,0x8001|(9<<6)], // helper byte 19 included
        [symbols.resetSecondStore,0x8008|(12<<6)], // duplicate reset lane
        [symbols.resetSecondStore,0x8008|(28<<6)], // beyond row geometry
        [symbols.resetFirstStore,0x6001|(6<<6)], // word not halfword
        [symbols.resetFirstStore,0xe000] // branched reset not supported
    ]){
        const bad=Buffer.from(b);bad.writeUInt16LE(word,p-0x08000000);
        assert.equal(analyze(bad,symbols),null,"reset mutation "+word.toString(16));
    }
    for(const [p,word] of [
        [symbols.ownerLeaf,0x1cc4], // clobbers r4
        [symbols.ownerLeaf,0xe000], // branch before return
        [symbols.helperFirstStore,0x7319], // owner row at active +29 after alias +17
        [symbols.helperFirstStore,0x77d9], // owner row +48, still within this layout (positive below)
        [symbols.helperSecondAddress,0x300d], // aliases callback +13
        [symbols.helperLoad,0x7809], // reads through scalar r1
        [symbols.helperSecondStore,0x7099], // writes +19 a second time
        [symbols.helperSecondStore,0x77c1], // owner row goes beyond stride
        [symbols.helperReturn,0x4700] // return through row pointer instead of LR
    ]) {
        const bad=Buffer.from(b);bad.writeUInt16LE(word,p-0x08000000);
        assert.equal(!!analyze(bad,symbols),word===0x77d9,"mutation "+word.toString(16));
    }
    for(const [p,xor] of [
        [symbols.writerHelperRead,1],  // destination
        [symbols.writerHelperRead,8],  // owner register
        [symbols.writerHelperRead,64], // non-matching slot
        [symbols.writerHelperRead,0x1000], // wrong access width
        [symbols.writerHelperArg,0x0100],  // wrong argument register
        [symbols.writerHelperArg,0x0800],  // CMP; not MOVS semantics
        [symbols.writerSetterRead,64] // also verify slot agreement in opposite direction
    ]){
        const mutant=Buffer.from(b), q=p-0x08000000;
        mutant.writeUInt16LE(mutant.readUInt16LE(q)^xor,q);
        assert.equal(analyze(mutant,symbols),null);
    }
    const mutant=Buffer.from(b), q=symbols.writerHelperArg-0x08000000;
    mutant.writeUInt16LE(mutant.readUInt16LE(q)^137,q);
    assert.equal(analyze(mutant,symbols).writerHelperPrep.argument.value,0);
}else{
    assert.equal(c.writerHelperPrep,null);
    assert.equal(c.writerRowHelper,null);
    assert.equal(c.writerRowReset,null);
}
for(const changed of [(addLayout?0x1c00:0)|0x44,(addLayout?0x1c00:0)|0x0c]) {
    const mutant=Buffer.from(b); mutant.writeUInt16LE(changed,symbols.writer+2-0x08000000);
    assert.equal(analyze(mutant,symbols),null);
}
for(const p of [symbols.sourceStore,symbols.dispatcherCall,symbols.writerCaller,symbols.writer+2,
    symbols.spriteDispatch+2,symbols.actorDispatch+2,symbols.actorDispatch+14,symbols.phaseZero,
    symbols.veneer,symbols.ownerLeaf,symbols.callback+6]) {
    const mutant=Buffer.from(b); mutant.writeUInt16LE(0x46c0,p-0x08000000);
    assert.equal(analyze(mutant,symbols),null);
}
assert.equal(analyze(b,{...symbols,writerCaller:symbols.otherPhase}),null);
assert.equal(analyze(b.subarray(0,0xe0),symbols),null);
console.log("PASS: relocated Thumb bytes derive stable private discovery evidence; 15 legacy controls plus prep/helper controls when present");
