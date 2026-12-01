"use strict";
const assert=require("node:assert/strict"),{decode,reconcile}=require("../mp2k-track");
const ROM=0x08000000;
for(const base of [0x130,0x290]){
    const rom=Buffer.alloc(0x500),u8=(at,...xs)=>xs.forEach((x,j)=>rom[base+at+j]=x),
        ptr=(at,to)=>rom.writeUInt32LE(ROM+base+to,base+at);
    // Note, inherited note, pattern call, following solo, and termination.
    u8(0,0xbb,41,0xd1,61,96,0x84,64,81,3,0x81,0xb3);
    ptr(11,0x30);u8(15,0xbd,10,11,0xb1);
    u8(0x30,0xbf,43,0xce,61,0x81,0xb4);
    const ok=()=>decode(rom,ROM+base),found=ok();
    assert.equal(found.failure,null);
    assert.deepEqual(found.commands.map(x=>x.kind),
        ["control","note","wait","note","wait","pattern","control","release","wait","return","control","control","end"]);
    const inherited=found.commands.find(x=>x.address===ROM+base+6);
    assert.equal(inherited.explicit,false);assert.equal(inherited.opcode,0xd1);
    assert.deepEqual(inherited.operands.map(x=>[x.kind,x.value]),[["key",64],["velocity",81],["gateOffset",3]]);
    assert.equal(found.commands.find(x=>x.kind==="pattern").operands[0].value,ROM+base+0x30);
    assert.equal(decode(rom,ROM+base,[[base+0x30,4]]).failure.reason,"invalid track branch");
    ptr(11,3);assert.match(ok().failure.reason,/overlapping|ambiguous/);
    ptr(11,10);assert.equal(ok().failure.reason,"pattern nesting limit");
    ptr(11,0x30);u8(0,1);assert.equal(ok().failure.reason,"missing running status");
    u8(0,0xb6);assert.equal(ok().failure.reason,"unrecognized command");
    u8(0,0xb2);ptr(1,0);assert.equal(ok().commands.length,1);
    u8(0,0xb9,6,4,19);ptr(4,0x20);u8(8,0xb1);u8(0x20,0xb1);
    assert.deepEqual(ok().commands.map(x=>x.kind),["memory","end","end"]);
    u8(2,16);assert.equal(ok().failure.reason,"unrecognized memory command");
    u8(0,0xb5,3);ptr(2,0);u8(6,0xb1);
    assert.deepEqual(ok().commands.map(x=>x.kind),["repeat","end"]);
    u8(0,0xcd,8,12,0xb1);
    assert.deepEqual(ok().commands[0].operands.map(x=>x.kind),["extension","echo"]);
    u8(1,127);assert.equal(ok().failure.reason,"unrecognized extension");
}
for(const base of [0x190,0x340]){
    const rom=Buffer.alloc(0x700),root=ROM+base,at=base;
    // A control operand is allowed to hold a high byte. If a separate
    // entry interprets that byte as FINE, their shared layout is ambiguous.
    rom.set([0xba,0xb1,0xb1],at);
    rom.set([0xb2],at+8);rom.writeUInt32LE(root+2,at+9);
    rom.set([0x81,0xb1],at+16);
    const score=offset=>decode(rom,root+offset),maps=(...offsets)=>
        new Map(offsets.map(n=>{const parsed=score(n);assert.equal(parsed.failure,null);return [root+n,parsed];}));
    const good=reconcile(maps(0,2,8,16));
    assert.equal(good.excluded.size,0);assert.equal(good.conflicts.size,0);
    for(const order of [[0,1,2,8,16],[16,8,2,1,0]]){
        const mixed=reconcile(maps(...order));
        assert.deepEqual([...mixed.conflicts],[root+1]);
        assert.deepEqual([...mixed.excluded].sort((a,b)=>a-b),[root,root+1]);
    }
}
console.log("PASS MP2K score graphs, arguments, implicit status, validated branches, shared suffixes, conflicting roots and rejecting mutations");
