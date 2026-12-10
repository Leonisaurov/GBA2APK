"use strict";
const assert=require("node:assert/strict");
const {createHash}=require("node:crypto");
const {inspect}=require("../closed-startup-data-fence");
const {make,specs}=require("./crt-complete-interval-holdout");
const B=0x08000000;
const digest=rom=>createHash("sha256").update(rom).digest("hex");
function range(rom,start,bytes,id="init"){
    return {start:B+start,bytes,id,kind:"initialized-data",hexBytes:rom.subarray(start,start+bytes).toString("hex")};
}
const evidence=(rom,...ranges)=>({romSha256:digest(rom),ranges});
function blFixture(p,callee,data){
    const rom=Buffer.alloc(0x500,0xff),w=(a,v)=>rom.writeUInt32LE(v>>>0,a),h=(a,v)=>rom.writeUInt16LE(v,a);
    const arm=0x104, pool=0xdc, literal=data-8;
    rom[0xb2]=0x96;
    w(0,0xea000000|((arm-8)/4));
    w(arm,0xe51f1000|(arm+8-pool));
    w(arm+4,0xe12fff11);
    w(pool,(B+p)|1);
    const delta=callee-p-4;
    h(p,0xf000|((delta>>12)&2047));h(p+2,0xf800|((delta>>1)&2047));
    // A literal and a branch that revisits only the branch start.
    h(p+4,0x4a00|((literal-((p+8)&~3))/4));
    h(p+6,0xe7fe);
    h(callee,0x4770);
    w(literal,B+data);
    w(data,0x11223344);w(data+4,0x55667788);
    return {rom,p,callee,data,literal};
}
for(const f of [blFixture(0x142,0x204,0x2c0),blFixture(0x238,0x186,0x314)]){
    const {rom,p,callee,data,literal}=f, exact=range(rom,data,8);
    const guard=inspect(rom,evidence(rom,exact));
    assert.ok(guard,"relocated closed BL fixture");
    assert.equal(guard.admission,false);
    assert.equal(guard.dataRangeCount,1);
    assert.ok(Object.isFrozen(guard));
    assert.ok(guard.intersects(B+data,1));
    assert.ok(guard.intersects(B+data-2,4),"an instruction starting before data can still cross");
    assert.ok(guard.intersects(B+data+7,1));
    assert.equal(guard.intersects(B+data+8,4),false);
    assert.equal(guard.intersects(B+data-4,4),false);
    assert.equal(guard.intersects(B+0x02000000+data,4),false,"no unstated mirror");
    assert.equal(guard.intersects(B+data,-1),false);
    assert.equal(guard.intersects(B+data,2.1),false);
    assert.equal(guard.intersects(B+p,4),false);
    const conflict=(at,sz)=>inspect(rom,evidence(rom,range(rom,at,sz,"wrong"),exact));
    assert.equal(conflict((p+2)&~3,4),null,"paired BL suffix protected");
    assert.equal(conflict(callee&~3,4),null,"actual LR-return leaf protected");
    assert.equal(conflict(literal,4),null,"literal itself is not the data it points to");
    assert.equal(conflict(data+4,4),null,"two owners cannot overlap");
    assert.equal(inspect(rom,evidence(rom,range(rom,data,4))),null,"non-padding uncovered tail");
    assert.equal(inspect(rom,evidence(rom,{...exact,hexBytes:"00".repeat(8)})),null,"incorrect original bytes");
    assert.equal(inspect(rom,{...evidence(rom,exact),romSha256:"0".repeat(64)}),null,"stale/foreign image");
    assert.equal(inspect(rom,evidence(rom,range(rom,0xc4,4,"gpio"),exact)),null,"GPIO lane cannot be fenced even if erased");
    const bad=Buffer.from(rom),dest=data-(p+6+4);
    bad.writeUInt16LE(0xe000|((dest>>1)&2047),p+6);
    assert.equal(inspect(bad,evidence(bad,range(bad,data,8))),null,"encoded edge enters data");
    const suffix=Buffer.from(rom);
    suffix.writeUInt16LE(0xe000|(((p+2-(p+6+4))>>1)&2047),p+6);
    assert.equal(inspect(suffix,evidence(suffix,range(suffix,data,8))),null,"encoded edge enters BL suffix");
    const opaque=Buffer.from(rom);opaque.writeUInt16LE(0x4700,p+6);
    assert.equal(inspect(opaque,evidence(opaque,range(opaque,data,8))),null,"unmodeled BX target");
    const nonleaf=Buffer.from(rom);nonleaf.writeUInt16LE(0x4686,callee);
    assert.equal(inspect(nonleaf,evidence(nonleaf,range(nonleaf,data,8))),null,"BL target must return exact original LR");
}
for(const spec of specs){
    const {rom,n,source}=make(spec);
    const layout=evidence(rom,range(rom,source-B,n));
    const f=inspect(rom,layout);
    assert.ok(f&&f.intersects(source,n),"relocated counted copy");
    layout.ranges[0].start+=4;
    assert.ok(f.intersects(source,1),"issued proof snapshots ranges");
    const bad=make(spec,"extra-ingress");
    assert.equal(inspect(bad.rom,evidence(bad.rom,range(bad.rom,bad.source-B,bad.n))),null,"bypass never completes induction");
}
console.log("Closed startup data fence: four rooted layouts; indexed interval, full BL and unsafe ingress controls passed");
