"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),crypto=require("node:crypto");
const {classicErasedSlotProbe,ordinaryCartModeProbe}=require("../../tools/crt-resource-audit");
const ROM=0x08000000, hash="4691845d1b45608f162479b5e7d1eed56088dc7720d2591d74b274d5c103f83b";
const [input,audit,java]=process.argv.slice(2);
const raw=fs.readFileSync(input);
assert.equal(crypto.createHash("sha256").update(raw).digest("hex"),hash,
    "the documentary offsets below describe exact public Apotris 4.2.0 only");
const current=classicErasedSlotProbe(raw),cartMode=ordinaryCartModeProbe(raw);
assert.equal(current.plans.length,1);assert.equal(current.sites.size,8);
assert.equal(cartMode.plans.length,1);
const p=current.plans[0],origin=p.address-ROM, first=p.offsets[0],h=(x,a)=>x.readUInt16LE(a);
const ref=a=>((a+4)&~3)+(h(raw,a)&255)*4;
const adjacentVersions=[raw.readUInt32LE(ref(origin+2)),raw.readUInt32LE(ref(origin+14))];
assert.equal(adjacentVersions[1],adjacentVersions[0]+1);
assert.ok(p.offsets.every((off,i)=>off===(0x400000<<i)-p.reservedBytes));
const bus=off=>off+4<=raw.length?raw.readUInt32LE(off):
    (((off>>>1)&65535)|((((off+2)>>>1)&65535)<<16))>>>0;
const observedValues=p.offsets.map(bus);
assert.ok(observedValues.every(v=>!adjacentVersions.includes(v)));
assert.deepEqual(p.reads.map(x=>parseInt(current.sites.get(x).assignment.match(/0x([a-f0-9]+)u/)[1],16)),
    observedValues.flatMap(v=>[v,v]));
function probeChange(name,fn){
    const x=Buffer.from(raw);fn(x);
    assert.equal(classicErasedSlotProbe(x).sites.size,0,name);
    console.log(name+": current matcher declines");
}
probeChange("variant A: immediate displacement, same effective first-slot word", x=>{
    const literal=ref(origin), old=x.readUInt32LE(literal);
    assert.equal(old,ROM+first);
    x.writeUInt32LE(old-4,literal);
    for(const off of [origin+4,origin+12]){
        const op=h(x,off);
        assert.equal((op>>>6)&31,0);
        const next=op+(1<<6); x.writeUInt16LE(next,off);
        assert.equal(x.readUInt32LE(literal)+4*((next>>>6)&31),old);
    }
});
probeChange("variant B: reversed CMP source operands, same EQ branch conditions",x=>{
    for(const off of [origin+6,origin+16]){
        const op=h(x,off);
        assert.equal(op&0xffc0,0x4280);
        const lhs=op&7,rhs=op>>>3&7;
        assert.notEqual(lhs,rhs);
        const next=(op&0xffc0)|(lhs<<3)|rhs;
        x.writeUInt16LE(next,off);
        assert.equal(h(x,off+2),h(raw,off+2)); // keep original control branch
        // Comparison order preserves Z exactly but not C/N/V; the
        // translator must keep the actual CMP, not replace all flags.
        for(const [a,b] of [[0,0],[1,2],[3,3],[0xffffffff,0],[0,0x80000000]])
            assert.equal(((a-b)|0)===0,((b-a)|0)===0);
    }
});
probeChange("negative: present import marker, cannot manufacture empty cartridge",x=>{
    x.writeUInt32LE(adjacentVersions[0],first);
    assert.equal(x.readUInt32LE(first),adjacentVersions[0]);
});
probeChange("negative: valid geometry but erased region not intact",x=>x[raw.length-1]=0);
console.log(JSON.stringify({staticSlotRecognition:current.sites.size,cartModeRecognition:cartMode.sites.size,
    slotAddresses:p.offsets.map(x=>"0x"+(ROM+x).toString(16)),
    guardedWords:observedValues.map(x=>"0x"+x.toString(16)),
    gameExecuted:false}));
if(audit&&java){
    const a=JSON.parse(fs.readFileSync(audit,"utf8"));
    const bodies=fs.readdirSync(java).filter(x=>/^JavaBlock\d+\.java$/.test(x))
        .map(x=>fs.readFileSync(java+"/"+x,"utf8"));
    const emitted=p.reads.filter(n=>bodies.some(x=>x.includes("/* 0x"+n.toString(16)+":")));
    const guarded=a.guardedMemory?.byOwner?.["erased-save-slot"]??0;
    assert.ok(guarded<=emitted.length,"no lowering without a decoded load");
    console.log(JSON.stringify({decoderBudget:a.budget,decoderBudgetReached:a.budgetReached,
        slotLoadsEmitted:emitted.length,slotLoadsGuarded:guarded}));
}
