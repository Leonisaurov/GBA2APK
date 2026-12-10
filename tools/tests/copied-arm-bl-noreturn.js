"use strict";
const assert=require("node:assert/strict"),{classify}=require("../cpuset-bank-audit");
for(const [src,dst,callee] of [[0x420,0x03000700,16],[0x890,0x02001a00,20]]){
    const rom=Buffer.alloc(0x1000),w=(p,x)=>rom.writeUInt32LE(x>>>0,src+p),
        bank={source:0x08000000+src,dest:dst,bytes:40,entryPoints:[dst]},
        call=0xeb000000|((callee-8)>>2);
    w(0,call);w(4,0xe12fff1e); // caller continuation is a real independent entry in one control
    w(callee,0xe1a00000);      // MOV r0,r0
    w(callee+4,0xe12fff1f);    // BX PC goes to callee+12, no change of ISA
    w(callee+8,0xe12fff1e);    // unreachable return must not anchor the loop
    w(callee+12,0xeafffffb);   // B callee
    const x=classify(rom,bank,true);
    assert.deepEqual(x.nonReturningCalls,[{site:dst,target:dst+callee,isa:"ARM"}]);
    assert.deepEqual(x.findings,[]);
    assert.deepEqual(x.instructions.map(q=>q.offset),[0,callee,callee+4,callee+12]);
    for(const [off,word] of [[callee,0xe3a0e001],[callee+4,0xe12fff1e],[callee+4,0x112fff1f],
        [callee+12,0xea000100],[callee+12,0xebfffffb]]){
        const mutated=Buffer.from(rom);mutated.writeUInt32LE(word>>>0,src+off);
        const d=classify(mutated,bank,true);
        assert.deepEqual(d.nonReturningCalls,[],"call may return, escape, or has unproved effects");
        assert(d.instructions.some(ins=>ins.offset===4));
    }
    const pred=Buffer.from(rom);pred.writeUInt32LE((call&0x0fffffff)>>>0,src);
    assert(classify(pred,bank,true).instructions.some(ins=>ins.offset===4),"BLEQ false keeps fallthrough");
    assert(classify(rom,{...bank,entryPoints:[dst,dst+4]},true).instructions.some(ins=>ins.offset===4),
        "known independent caller continuation is still emitted");
}
console.log("PASS copied ARM BL to closed MOV/BX PC loop: two locations and guarded continuations");
