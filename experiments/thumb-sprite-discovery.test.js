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
    for(const [p,xor] of [
        [symbols.writerHelperRead,1], [symbols.writerHelperRead,8], [symbols.writerHelperRead,64],
        [symbols.writerHelperRead,0x1000], [symbols.writerHelperArg,0x0100], [symbols.writerHelperArg,0x0800],
        [symbols.writerSetterRead,64]
    ]){
        const mutant=Buffer.from(b), q=p-0x08000000;
        mutant.writeUInt16LE(mutant.readUInt16LE(q)^xor,q);
        assert.equal(analyze(mutant,symbols),null);
    }
    const mutant=Buffer.from(b), q=symbols.writerHelperArg-0x08000000;
    mutant.writeUInt16LE(mutant.readUInt16LE(q)^137,q);
    assert.equal(analyze(mutant,symbols).writerHelperPrep.argument.value,0);
}else assert.equal(c.writerHelperPrep,null);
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
console.log("PASS: relocated Thumb bytes derive stable private discovery evidence; fifteen negative images/anchors");
