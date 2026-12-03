"use strict";
// Test the proposed receipt boundary, not the compiler or a guest decoder.
const assert = require("node:assert/strict");
const unknown = reason => ({kind:"unknown",reason});
function cell(address){
    if(!Number.isInteger(address)||address<0||address>0xffffffff)return null;
    const region=(address>>>24)&15;
    if(region===2)return 0x02000000|(address&0x3ffff);
    if(region===3)return 0x03000000|(address&0x7fff);
    return null;
}
function receipt(ins,states,emitted,complete=true){
    const word=ins>>>0;
    // ARM ordinary post-index immediate LDR pc, not LDRT, LDRB or register-offset.
    if((word&0x0f70f000)!==0x0410f000||word>>>28>=14||((word>>>16)&15)===15)
        return unknown("unsupported-shape");
    // EQ is the only predicate this small fixture models.
    if(word>>>28!==0||!complete||!states.length||states.some(s=>typeof s.z!=="boolean"))
        return unknown("paths");
    const taken=states.filter(s=>s.z);
    if(!taken.length)return {kind:"not-taken",read:false,writeback:false};
    const witnesses=[];
    for(const s of taken){
        const ea=cell(s.base);
        if(ea===null||(ea&3)!==0||!s.ordinaryData)return unknown("not-ordinary-aligned-wram");
        let last=null;
        for(const e of s.events){
            if(e.exec==="no")continue;
            if(e.kind==="barrier")return unknown("unproved-boundary");
            if(!Number.isInteger(e.address)||cell(e.address)===null||![1,2,4].includes(e.width))
                return unknown("unbounded-write");
            if(!Array.from({length:e.width},(_,i)=>cell(e.address+i)).some(b=>b>=ea&&b<ea+4))
                continue;
            if(e.exec==="yes"&&e.width===4&&cell(e.address)===ea&&
               e.provenance==="retired-adr-store"&&Number.isInteger(e.value)&&e.value>=0&&e.value<=0xffffffff)
                last={store:e.site,raw:e.value};
            else last=null;
        }
        if(!last)return unknown("no-reaching-whole-word");
        const key=(last.raw&~3)>>>0;
        if(key<0x08000000||key>=0x0a000000||!emitted.has(key))
            return unknown("no-emitted-arm-target");
        witnesses.push({cell:ea,store:last.store,raw:last.raw,key});
    }
    if(new Set(witnesses.map(w=>w.key)).size!==1)return unknown("multiple-targets");
    return {kind:"closed",target:witnesses[0].key,witnesses,read:true,writeback:true};
}
const ldreq=0x0494f004, word=0x02002400, key=0x08000230, key2=0x080002a0;
const emitted=new Set([key,key2]);
const seed={kind:"store",address:word,width:4,exec:"yes",provenance:"retired-adr-store",site:0x08000218,value:key};
const taken={z:true,base:word,ordinaryData:true,events:[seed]}, ignored={z:false,base:0x04000200,events:[]};
assert.deepEqual(receipt(ldreq,[ignored],emitted),{kind:"not-taken",read:false,writeback:false});
assert.equal(receipt(ldreq,[taken,ignored],emitted).target,key);
assert.equal(receipt(ldreq,[taken],new Set()).reason,"no-emitted-arm-target");
assert.equal(receipt(ldreq,[{...taken,base:0x04000200}],emitted).reason,"not-ordinary-aligned-wram");
assert.equal(receipt(ldreq,[{...taken,ordinaryData:false}],emitted).reason,"not-ordinary-aligned-wram");
assert.equal(receipt(ldreq,[{...taken,base:word+1}],emitted).reason,"not-ordinary-aligned-wram");
assert.equal(receipt(ldreq,[taken],emitted,false).reason,"paths");

// A byte write through an EWRAM mirror aliases the low lane of the pointer.
const mirror={kind:"store",address:0x02042400,width:1,exec:"yes",site:0x08000220};
assert.equal(receipt(ldreq,[{...taken,events:[seed,mirror]}],emitted).reason,"no-reaching-whole-word");
assert.equal(receipt(ldreq,[{...taken,base:0x02042400}],emitted).target,key);
// A predicated producer didn't execute on a feasible path where this load does.
// A different/uncertain flag epoch cannot be promoted to an always-retired write.
for(const exec of ["no","unknown"])
    assert.equal(receipt(ldreq,[taken,{...taken,events:[{...seed,exec}]}],emitted).reason,"no-reaching-whole-word");
assert.equal(receipt(ldreq,[{...taken,events:[seed,{kind:"barrier",exec:"yes"}]}],emitted).reason,"unproved-boundary");
assert.equal(receipt(ldreq,[taken,{...taken,events:[{...seed,value:key2}]}],emitted).reason,"multiple-targets");
console.log("PASS: audit receipt model retains one emitted ARM target only with all taken-path obligations");
