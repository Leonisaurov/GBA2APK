'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const crt=require('../crt-resource-audit'),{classify}=require('../cpuset-bank-audit');
const d=process.argv[2];
const op=[
    0xe3a00301,0xe5b01200,0xe0011821,0xe2612000,0xe0011002,0xe1c010b2,
    0xe5302208,0xe1822001,0xe0c020b8,0xe3a00409,0xe38008af,0xe0020190,
    0xe1a02e22,0xe28f3030,0xe7933102,0xe3530000,0x012fff1e,0xe14f2000,
    0xe321f09f,0xe92d4004,0xe1a00001,0xe1a0e00f,0xe12fff13,0xe8bd4004,
    0xe321f092,0xe169f002,0xe12fff1e,
];
for(const [handlerOffset,publisher,vector] of [[0x120,0x600,0x03fffffc],[0x1a0,0x700,0x03007ffc]]){
    const b=fs.readFileSync(path.join(d,'mixed-0.gba')),
        source=0x1200,dest=0x03000100,handler=dest+handlerOffset,table=handler+0x6c;
    const h=(p,v)=>b.writeUInt16LE(v,p),w=(p,v)=>b.writeUInt32LE(v>>>0,p);
    op.forEach((v,i)=>w(source+handlerOffset+4*i,v));
    const lit=(p,reg,at,value)=>{
        w(at,value);h(p,0x4800|reg<<8|((at-((p+4)&~3))/4));
    };
    h(publisher,0x2300);lit(publisher+2,2,publisher+68,table);
    lit(publisher+4,1,publisher+72,0x04000208);h(publisher+6,0x800b);
    for(let i=0;i<16;i++)h(publisher+8+2*i,0x6013|i<<6);
    lit(publisher+56,3,publisher+104,handler);lit(publisher+58,2,publisher+100,vector);
    h(publisher+60,0x6013);
    const plan=x=>crt.closedPlans(x,true)[0].rows[0].bank;
    const accepted=plan(b),bx=handler+88;
    assert.equal(accepted.irqEntry,handler);
    assert.ok(accepted.entryPoints.includes(handler));
    assert.ok(accepted.instructions.some(x=>x.offset===handlerOffset+92&&!x.thumb));
    assert.ok(!accepted.instructions.some(x=>x.offset>=table-dest&&x.offset<table-dest+64));
    assert.ok(!accepted.guardedCalls.some(x=>x.offset===bx-dest)); // no fictitious callback
    const localized=classify(b,{...accepted,entryPoints:[handler]},true);
    assert.deepEqual(localized.findings,[]);
    assert.deepEqual(Array.from(localized.unresolved),[bx]);
    for(const [position,word,wide] of [
        [publisher+60,0x6012,false], [publisher+100,0x03fffff8,true],
        [publisher+68,table+4,true], [publisher+8,0x6053,false],
        [source+handlerOffset+36,0xe3a00408,true],
        [source+handlerOffset+0x6c,0x08000101,true],
    ]){
        const m=Buffer.from(b);
        if(wide)m.writeUInt32LE(word>>>0,position);else m.writeUInt16LE(word,position);
        assert.ok(!plan(m).entryPoints.includes(handler));
    }

    // Synthetic callback frontiers: emit normal Thumb instructions but
    // keep all unproved BLs and epilogues absent. Opaque words are each
    // accepted only at their exact MMIO consumers.
    const cb=0x360, code=source+cb, setter=0x900, call=publisher+88;
    h(call-6,0x0020);lit(call-4,1,publisher+96,dest+cb+1);
    const delta=setter-(call+4);
    h(call,0xf000|((delta>>12)&2047));h(call+2,0xf800|((delta>>1)&2047));
    [0x2800,0xd008,0x1e43,0x4218,0xd105,0x4b03,0x4343,0x4a03,0x0f1b,0x009b,0x5099,0x4770]
        .forEach((x,i)=>h(setter+2*i,x));
    w(setter+24,0x09af0000);w(setter+28,table);
    for(let i=0;i<=0xc4;i+=2)h(code+i,0x46c0);
    [0xb5f8,0x46de,0x4657,0x464e,0x4645].forEach((x,i)=>h(code+2*i,x));
    [0x7a23,0xb5e0,0x2b00,0xd00e].forEach((x,i)=>h(code+12+2*i,x));
    lit(code+0x22,1,code+0x1d8,0x040000c6);
    lit(code+0x24,3,code+0x1dc,0x040000d2);
    lit(code+0x2c,2,code+0x1e0,0xffffb600);
    h(code+0x2e,0x800a);h(code+0x30,0x801a);
    h(code+0x32,0xd003); // sibling path can reach the second DMA; first reaches BL frontier
    h(code+0x38,0xf000);h(code+0x3a,0xf800);
    lit(code+0x76,3,code+0x1e4,0x040000b0);
    lit(code+0x84,2,code+0x1e8,0xa2600001);
    h(code+0x86,0x609a);h(code+0x9a,0xf000);h(code+0x9c,0xf800);
    const partial=plan(b);
    assert.ok(partial.entryPoints.includes(dest+cb+1));
    assert.ok(!partial.instructions.some(x=>x.offset===cb+0x38||x.offset===cb+0x9a));
    for(const [q,val,wide] of [
        [setter+24,0x19af0000,true],
        [code+0x2e,0x800b,false],
        [code+0x1e8,0xa2600002,true],
        [code+0x58,0xf000,false],
    ]){
        const m=Buffer.from(b);
        if(wide)m.writeUInt32LE(val>>>0,q);else m.writeUInt16LE(val,q);
        assert.ok(!plan(m).entryPoints.includes(dest+cb+1));
    }
    const alias=Buffer.from(b),aliasAt=code+0x58,pool=code+0x1e8;
    alias.writeUInt16LE(0x4800|((pool-((aliasAt+4)&~3))/4),aliasAt);
    assert.ok(!plan(alias).entryPoints.includes(dest+cb+1));

    const owner=dest+0x2800, resume=0x08000a01;
    // Same owner field offsets, independently relocated external producer.
    lit(publisher-40,2,publisher+108,owner);h(publisher-38,0x4693);
    h(call-10,0x465a);lit(call-8,3,publisher+112,resume);h(call-2,0x6153);
    h(resume-0x08000000-1,0x4770);
    lit(code+0xa,4,code+0x1d4,owner);
    [0x6963,0x2b00,0xd001].forEach((x,i)=>h(code+0x32+2*i,x));
    h(code+0x38,0xf000);h(code+0x3a,0xf800|((0x224-0x3c)/2));h(code+0x224,0x4718);
    const scoped=plan(b);
    assert.ok(scoped.instructions.some(x=>x.offset===cb+0x38&&x.width===4));
    assert.ok(scoped.instructions.some(x=>x.offset===cb+0x3c));
    assert.deepEqual(scoped.guardedCalls.find(x=>x.offset===cb+0x224),{offset:cb+0x224,reg:3,target:resume});
    for(const [q,op] of [[publisher-38,0x469b],[call-2,0x6113],[code+0x224,0x4720],[code+0x32,0x6923]]){
        const bad=Buffer.from(b);bad.writeUInt16LE(op,q);
        assert.ok(!plan(bad).guardedCalls.some(x=>x.offset===cb+0x224));
    }

    const setup=0x260, setupTarget=0x08000a21;
    h(code+0x48,0xd100);h(code+0x4a,0xe0bd);
    h(code+0x1c8,0xf000);h(code+0x1ca,0xf800|((setup-0x1cc)/2));
    h(code+0x1cc,0xe73e);
    w(code+setup,0xe7fd4778);w(code+setup+4,0xe59fc000);
    w(code+setup+8,0xe12fff1c);w(code+setup+12,setupTarget);
    h(setupTarget-0x08000000-1,0x4770);
    const setupPlan=plan(b);
    assert.ok(setupPlan.instructions.some(x=>x.offset===cb+0x1c8&&x.thumb&&x.width===4));
    assert.ok(setupPlan.instructions.some(x=>x.offset===cb+0x1cc&&x.thumb));
    assert.ok(setupPlan.instructions.some(x=>x.offset===cb+setup+4&&!x.thumb));
    assert.deepEqual(setupPlan.guardedCalls.find(x=>x.offset===cb+setup+8),
        {offset:cb+setup+8,reg:12,target:setupTarget});
    for(const [q,op,wide] of [
        [code+0x1cc,0xe73d,false], [code+setup,0xe7fd46c0,true],
        [code+setup+4,0xe59fb000,true], [code+setup+12,setupTarget-1,true],
    ]){
        const bad=Buffer.from(b);
        if(wide)bad.writeUInt32LE(op>>>0,q);else bad.writeUInt16LE(op,q);
        const rejected=plan(bad);
        assert.ok(!rejected.instructions.some(x=>x.offset===cb+0x1c8));
        assert.ok(!rejected.externalTargets.includes(setupTarget));
    }
    h(code+0x94,0xd007);
    [0x7f23,0x2b00,0xd10a].forEach((x,i)=>h(code+0xa6+2*i,x));
    [
        0x6a63,0x4699,0x6aa3,0x0022,0x4698,0x2101,0x2300,0x468b,0x469c,0x6a25,
        0x322c,0xe00b,0x2000,0x00f9,0x1bc9,0x0089,0x4441,0x7448,0x75c8,0x8010,
        0x3301,0x3202,0x2b10,0xd014,0x4659,0x4099,0x420d,0xd0f7,0x7817,0x3f01,
        0xd3f4,0x013e,0x46b2,0x464e,0x4650,0x5980,0x2800,0xdbe5,0x4660,0x3301,
        0x4308,0x4684,0x3202,0x2b10,0xd1ea,0x4663,0x6223,
    ].forEach((x,i)=>h(code+0xc2+2*i,x));
    const loop=plan(b);
    assert.ok(loop.vblank.queueLoop);
    assert.ok(loop.instructions.some(x=>x.offset===cb+0x11e));
    assert.ok(!loop.instructions.some(x=>x.offset===cb+0x120));
    for(const [q,op] of [[0xee,0x2b11],[0x11a,0xd1eb],[0x11e,0x6263]]){
        const bad=Buffer.from(b);bad.writeUInt16LE(op,code+q);
        assert.equal(plan(bad).vblank.queueLoop,false);
        assert.ok(!plan(bad).instructions.some(x=>x.offset===cb+0xc2));
    }

    for(let i=0x120;i<0x1ae;i+=2)h(code+i,0x46c0);
    [0xbcf0,0x46bb,0x46b2,0x46a9,0x46a0,0xbcf8,0xbc01,0x4700]
        .forEach((x,i)=>h(code+0xac+2*i,x));
    h(code+0x120,0x344c);h(code+0x122,0x79a3);
    lit(code+0x124,5,code+0x1ec,owner);h(code+0x126,0x2b00);h(code+0x128,0xd051);
    lit(code+0x1ce,6,code+0x1f0,owner+4);h(code+0x1d0,0xe7c0);
    h(code+0x168,0x2b00);h(code+0x16a,0xd01c);
    const mixer=0x280;
    for(const site of [0x186,0x1a8]){
        h(code+site,0xf000);h(code+site+2,0xf800|((mixer-site-4)/2));
    }
    h(code+0x1ac,0xe77e);
    w(code+mixer,0xe7fd4778);w(code+mixer+4,0xea000000);
    w(code+mixer+12,0xe12fff1e);
    const audio=plan(b);
    assert.ok(audio.vblank.audio);
    assert.ok(audio.entryPoints.includes(dest+cb+mixer+1));
    assert.ok(audio.instructions.some(x=>x.offset===cb+0xba&&x.thumb));
    assert.ok(audio.instructions.some(x=>x.offset===cb+mixer+12&&!x.thumb));
    assert.ok(!audio.instructions.some(x=>x.offset===cb+0x12a||x.offset===cb+0x18a));
    for(const [q,op,wide] of [
        [0xba,0x4708,false], [0x1aa,0xf800,false],
        [mixer+12,0xe12fff13,true], [0x1d0,0xe7c1,false],
    ]){
        const bad=Buffer.from(b);if(wide)bad.writeUInt32LE(op>>>0,code+q);else bad.writeUInt16LE(op,code+q);
        assert.ok(!plan(bad).vblank.audio);
    }
}
console.log('PASS 2 relocated CRT IRQ publishers and 12 incompatible vector/table/body mutations; 2 VBlank frontiers, 2 owner calls, 2 constant interworking veneers, 2 queue and audio paths, 40 negatives');
