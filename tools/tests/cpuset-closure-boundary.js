"use strict";
const assert=require("node:assert/strict"),{classify}=require("../cpuset-bank-audit"),{prove}=require("../thumb-stack-provenance");
const ROM=0x08000000;
// Entire ROM image and both entry layouts are synthetic: no external file,
// title data, or lookup by game code. Only diagnostic classification is
// exercised, so positive checks do not by themselves install code.
function model(z,intothumb){
    const r=Buffer.alloc(0x2000),s=0x500+z,d=0x03000240+z,external=0x900+z,
        h=(at,v)=>r.writeUInt16LE(v,s+at),w=(at,v)=>r.writeUInt32LE(v>>>0,s+at),bl=(p,t)=>{
            const delta=t-p-4;h(p,0xf000|((delta>>12)&2047));h(p+2,0xf800|((delta>>1)&2047));
        };
    bl(0,0x20);
    // Conventional call return executes a PC-relative load and then falls
    // into its own nearby pool. This suffix must not be reached if the
    // exact later transfer is proved nonreturning.
    h(4,0x4800);h(6,0x46c0);w(8,0x46c046c0);h(12,0x4770);
    h(0x20,0x4778);h(0x22,0xe7fd);
    w(0x24,0xe59fc000);w(0x28,0xe12fff1c);
    w(0x2c,ROM+external+Number(intothumb));
    if(intothumb)r.writeUInt16LE(0xe7fe,external);else r.writeUInt32LE(0xeafffffe,external);
    return {r,s,d,external,intothumb,w,bank:{source:ROM+s,dest:d,bytes:64,entryPoints:[d|1]}};
}
for(const [z,t] of [[0,true],[0x144,false]]){
    const f=model(z,t),original=classify(f.r,f.bank,true);
    assert(original.externalTargets.includes(ROM+f.external+Number(t)));
    assert(original.guardedCalls.some(x=>x.offset===0x28&&x.target===ROM+f.external+Number(t)));
    assert(original.findings.includes("intervalos de código incompatibles"));
    assert(original.instructions.some(x=>x.offset===4));
    assert.equal(original.nonReturningCalls.length,0);
    // A closed loop in the exact destination ISA *inside* the bank
    // already allows the existing proof to discard this continuation.
    f.w(0x24,0xeafffffe);
    const known=classify(f.r,f.bank,true);
    assert.deepEqual(known.findings,[]);
    assert.equal(known.nonReturningCalls.length,1);
    assert(!known.instructions.some(x=>x.offset===4));
    // Lose the terminal proof as soon as that exact target can return.
    f.w(0x24,0xe12fff1e);
    const ret=classify(f.r,f.bank,true);
    assert(ret.findings.includes("intervalos de código incompatibles"));
    assert(ret.instructions.some(x=>x.offset===4));
}
for(const pad of [0,48]){
    // An original fixture, not an epilogue copied from a cartridge.
    // Save r4/r5/r7 and LR, then save r8/r10/r9 in low temporaries.
    // 16 + 12 + 24 = 52 bytes; the incoming LR is at SP+48.
    const words=[...Array(pad).fill(0x46c0),
        0xb5b0,0x4644,0x4655,0x464e,0xb470,0xb086,
        0x9301,0x9104,0x2900,0xd001,0x2001,0xe000,0x2002,
        0xb006,0xbc70,0x46a0,0x46aa,0x46b1,0xbcb0,0xbc04,0x4710];
    const entry=2*pad,bx=2*(words.length-1);
    assert.equal(prove({words,entry,bx}),"entry-link");
    const overwrite=words.slice();overwrite[pad+6]=0x930c; // overwrite the saved incoming LR slot
    assert.equal(prove({words:overwrite,entry,bx}),"unknown");
    assert.equal(prove({words,entry,bx,extra:[entry+26]}),"unknown");
}
console.log("PASS two installed-bank interworking boundaries and two bounded high-register epilogue relocations");
