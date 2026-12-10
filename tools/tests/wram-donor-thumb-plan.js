"use strict";
const assert=require("node:assert/strict");
const {inspect}=require("../arm-rooted-wram-dma-paths");
const {plan}=require("../wram-donor-thumb-plan");
const {fixture,layouts}=require("./fragmented-wram-live");
const B=0x08000000;
let accepted=0,rejected=0;
function run(s,shift,cut){
    const f=fixture(s,"complete",true,cut), rom=f.rom;
    // The original ROM fixture's unrelated payload locations are blank.
    // The only origin of each instruction halfword is an ARM LDR/STRH
    // initializer literal in the same tested program.
    rom.fill(0xff,s.prefix,s.prefix+cut);rom.fill(0xff,s.suffix,s.suffix+12-cut);
    const base=s.ram+shift,ldr=f.labels.join+4,pool=ldr+8+(rom.readUInt32LE(ldr)&0xfff);
    rom.writeUInt32LE(base|1,pool);
    const proof=inspect(rom), result=plan(rom,proof);
    assert.equal(proof.status,"proved-rooted-wram-dma-paths",JSON.stringify(proof));
    assert.equal(result.status,"candidate-strh-donor-thumb-plan",JSON.stringify(result));
    assert.equal(result.admission,false);
    assert.equal(result.image.kind,"arm-strh-origin");assert.equal(result.image.virtualStart,base);
    assert.match(result.imageId,/^[a-f0-9]{64}$/);
    assert.deepEqual(result.heads.map(x=>x.key),[0,4,6,8,10].map(n=>(base+n)|1));
    assert.deepEqual(result.heads.map(x=>x.dest),[base+9,base+7,B+f.labels.returned,base+11,base+5]);
    const first=result.heads[0], all=proof.donorProof.stores;
    assert.equal(first.targetKey,base+9);assert.equal(first.continuationKey,base+5);
    const previous=first.origins[0], next=first.origins[2];
    const secondHalfPhysical=cut===2?f.donor.suffix:f.donor.prefix+2;
    assert.equal(previous.fragment===next.fragment,cut!==2);
    assert.equal(previous.donorPhysical,f.donor.prefix);assert.equal(next.donorPhysical,secondHalfPhysical);
    assert.equal(first.origins[1].sourceAddress,previous.sourceLiteral+1);
    assert.equal(first.origins[3].sourceAddress,next.sourceLiteral+1);
    assert.equal(previous.storeSite,all.find(x=>x.raw===f.donor.prefix).site);
    assert.equal(next.storeSite,all.find(x=>x.raw===secondHalfPhysical).site);
    assert.equal(rom.readUInt16LE(previous.sourceLiteral-B),0xf000);
    assert.equal(rom.readUInt16LE(next.sourceLiteral-B),0xf802);
    assert.equal(result.heads[2].bind.register,6);assert.equal(result.heads.at(-1).bind.register,14);
    assert(!JSON.stringify(result).includes('"lastLatch"'));
    assert(!JSON.stringify(result).includes('"half"'));
    accepted++;
    const deny=(r,p,reason)=>{
        const x=plan(r,p);assert.equal(x.status,"indeterminate",JSON.stringify(x));assert.equal(x.admission,false);
        if(reason)assert.equal(x.reason,reason);
        assert(!("heads" in x));assert(!("image" in x));rejected++;
    };
    deny(rom,{...proof,donorProof:{...proof.donorProof}},"signature-donor");
    const changed=Buffer.from(rom);changed[0xb2]^=1;
    deny(changed,proof,"donor");
    deny(rom,{...proof,paths:{...proof.paths,taken:proof.paths.taken.slice(1)}},"path");
    const mis=proof.signatures.map((r,i)=>i? r:{...r,beatSha256:"0".repeat(64)});
    deny(rom,{...proof,signatures:mis},"signature-fragment");
    const mut=(address,n)=>{
        const m=Buffer.from(rom);m.writeUInt16LE(n,address-B);
        const p=inspect(m);
        assert.equal(p.status,"proved-rooted-wram-dma-paths",JSON.stringify(p));
        return [m,p];
    };
    deny(...mut(previous.sourceLiteral,0xf7ff),"bl-window");
    deny(...mut(next.sourceLiteral,0xff00),"bl-window");
    deny(...mut(next.sourceLiteral,0xf801),"incomplete-thumb");
    deny(...mut(next.sourceLiteral,0x46c0),"bl-pair");
    const op=result.heads.find(h=>h.address===base+10).origins[0].sourceLiteral;
    deny(...mut(op,0x4738),"unsupported-thumb");
    deny(...mut(op,0x4730),"incomplete-thumb");
    const marker=result.heads.find(h=>h.address===base+8).origins[0].sourceLiteral;
    const rewrite=plan(...mut(marker,0x244a));
    assert.equal(rewrite.status,"candidate-strh-donor-thumb-plan",JSON.stringify(rewrite));
    assert.notEqual(rewrite.imageId,result.imageId);
    assert.notEqual(rewrite.heads[3].emit,result.heads[3].emit);
    assert.equal(rewrite.heads[4].emit,result.heads[4].emit);
    accepted++;
}
for(const s of layouts)for(const shift of [0,s.mirror])for(const cut of [2,4,6])run(s,shift,cut);
console.log("STRH-only WRAM Thumb AOT: "+accepted+" candidates, "+rejected+" no-effect declines; no contiguous ROM twin");
