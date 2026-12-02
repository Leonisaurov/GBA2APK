"use strict";
const assert=require("node:assert/strict"),{classify}=require("../cpuset-bank-audit"),ROM=0x08000000;
for(const [start,dest,reg,at] of [[0x4a0,0x03000900,2,18],[0x722,0x02001706,5,16]]){
    const b=Buffer.alloc(0x1000),h=(p,v)=>b.writeUInt16LE(v,start+p);
    const pool=((start+4)&~3)+28-start,target=(dest+at)|1;
    h(0,0x4807|reg<<8);h(2,0x4700|reg<<3);h(at,0x4770);b.writeUInt32LE(target,start+pool);
    const opts={source:ROM+start,dest,bytes:40,entryPoints:[dest|1]};
    const got=classify(b,opts,true);
    assert.deepEqual(got.findings,[]);
    assert.deepEqual(got.entries,[dest|1,target]);
    assert.deepEqual(got.stateChanges,[],"same-mode jump must not signal interworking");
    assert.deepEqual(got.guardedCalls,[{offset:2,reg,target}]);
    for(const pointer of [target&~1,(dest+pool)|1,(ROM+start+at)|1,(dest+40)|1]){
        const c=Buffer.from(b);c.writeUInt32LE(pointer,start+pool);
        assert(classify(c,opts).findings.length,"reject an unaligned ARM, pool, ROM source or outside pointer");
    }
    assert(classify(b,{...opts,entryPoints:[dest|1,dest+3]}).findings.length,"alternate root skips literal");
    assert(classify(b,{...opts,dest:dest+2,entryPoints:[dest+3]}).findings.length,"wrong source phase");
}
console.log("PASS copied Thumb literal to Thumb in two phases; twelve adversarial paths rejected");
