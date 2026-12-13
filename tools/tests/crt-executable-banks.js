"use strict";
const fs=require("node:fs"),assert=require("node:assert/strict"),
    api=require("../crt-resource-audit"),ROM=0x08000000,dir=process.argv[2];
for(let i=0;i<3;i++){
    const b=Buffer.alloc(0x1200),w=(p,v)=>b.writeUInt32LE(v>>>0,p),h=(p,v)=>b.writeUInt16LE(v,p);
    const entry=0x240+i*0x48,table=entry+64,pool=entry+136,export0=entry+168,
        a=0x02003400+i*0x100,z=0x03004500+i*0x100,zero=0x02008120+i*0x100,
        arm=i?z:a,thumb=i?a:z,source0=0x800+i*0x140,source1=source0+80,fill=source0+152;
    const ldr=(p,r,at,v)=>{w(p,0xe59f0000|(r<<12)|(at-p-8));w(at,v);};
    w(0,0xea000000|((entry-8)>>2));b[0xb2]=0x96;
    const startup=[0xe28f4038,0xe8b40007,0xe3500000,0x1f0b0000,0x1afffffb];
    startup.forEach((v,j)=>w(entry+4*j,v));
    for(let j=0;j<2;j++){
        const p=entry+20+12*j,t=j?(i?ROM+export0+1:thumb+1):arm;
        ldr(p,2,pool+4*j,t);w(p+4,0xe1a0e00f);w(p+8,0xe12fff12);
    }
    w(entry+44,0xeafffffe);
    [ROM+source0,arm,0x84000010,ROM+source1,thumb,0x84000010,
        ROM+fill,zero,0x85000004,0,0,0].forEach((v,j)=>w(table+4*j,v));
    if(i){
        h(export0,0x4b00);h(export0+2,0x4718);w(export0+4,thumb+1);
    }else{
        [0x46c04778,0xe51ff004,arm,0xe7fd4778,0xe59fc000,0xe12fff1c,thumb+1]
            .forEach((v,j)=>w(export0+4*j,v));
    }
    const literalTail=i===2,returnToRom=ROM+0xb40+Number(i===1);
    w(source0,0xe59f6008);w(source0+4,literalTail?0xe1a00000:0xe59f2008);
    w(source0+8,literalTail?0xe59ff004:0xe12fff12);
    w(source0+16,0x6543+i);w(source0+20,returnToRom);
    if(i===1){h(0xb40,0x253a);h(0xb42,0x4770);}
    else {w(0xb40,0xe3a05039+i);w(0xb44,0xe12fff1e);}
    [0xb510,0x2772+i,0xbc10,0xbc04,0x4710].forEach((v,j)=>h(source1+2*j,v));
    const planned=api.closedPlans(b);
    assert.equal(planned.length,1);assert.deepEqual(planned[0].rows.map(r=>r.bank?.entryPoints??[]),[[arm],[thumb+1],[]]);
    const evidence=api.audit(b).ramCodeCandidates;
    assert.deepEqual(evidence.map(r=>[r.status,r.anchors,r.codeBytes,r.literalBytes,r.unclassifiedBytes]),[
        ["candidate-with-decoded-control-flow",[{address:arm,isa:"ARM"}],12,8,44],
        ["candidate-with-decoded-control-flow",[{address:thumb,isa:"Thumb"}],10,0,54]]);
    const computed=Buffer.from(b);computed.writeUInt32LE(0xe12fff14,source0+8);
    const [unresolved]=api.audit(computed).ramCodeCandidates;
    assert.equal(unresolved.status,"candidate-with-unresolved-control-flow");
    assert.deepEqual(unresolved.unresolved,[arm+8]);
    assert.deepEqual(planned[0].rows[0].bank.externalTargets,[returnToRom]);
    assert.deepEqual(planned[0].rows[0].bank.guardedCalls,
        [literalTail?{offset:8,literalOffset:20,target:returnToRom}:{offset:8,reg:2,target:returnToRom}]);
    // Both exact transfers may return to their owned ARM entry. LDR PC
    // verifies the literal at its bus lane; BX verifies the live register.
    // Neither may execute the shared literal as code or land unaligned.
    const loop=Buffer.from(b);loop.writeUInt32LE(arm,source0+20);
    const local=api.closedPlans(loop);
    assert.equal(local.length,1);
    assert.deepEqual(local[0].rows[0].bank.externalTargets,[]);
    assert.deepEqual(local[0].rows[0].bank.guardedCalls,
        [literalTail?{offset:8,literalOffset:20,target:arm}:{offset:8,reg:2,target:arm}]);
    for(const target of [arm+2,arm+20,ROM+source0,ROM+0xb42,ROM+0x1270,...(literalTail?[ROM+0xb41]:[])]){
        const invalid=Buffer.from(b);invalid.writeUInt32LE(target,source0+20);
        assert.equal(api.closedPlans(invalid).length,0);
    }
    const alternate=Buffer.from(b);
    alternate.writeUInt32LE(0x46c04778,0xc0);alternate.writeUInt32LE(0xe51ff004,0xc4);
    alternate.writeUInt32LE(arm+8,0xc8);
    assert.equal(api.closedPlans(alternate).length,literalTail?1:0); // LDR PC needs no predecessor
    if(literalTail){
        for(const op of [0x159ff004,0xe5dff004,0xe49ff004]){
            const unsupported=Buffer.from(b);unsupported.writeUInt32LE(op,source0+8);
            assert.equal(api.closedPlans(unsupported).length,0);
        }
    }
    if(i){
        const delayed=Buffer.from(b),thunk=export0+32,bl=export0+8,ptr=export0+40;
        const put=(x,at,v)=>x.writeUInt16LE(v,at);
        put(delayed,export0,0x4f00|((ptr-((export0+4)&~3))/4));
        [0x0023,0x1da0,0x44e0].forEach((v,j)=>put(delayed,export0+2+2*j,v));
        const off=thunk-bl-4;
        put(delayed,bl,0xf000|((off>>12)&2047));put(delayed,bl+2,0xf800|((off>>1)&2047));
        put(delayed,bl+4,0x4770);put(delayed,thunk,0x4738);delayed.writeUInt32LE(thumb+1,ptr);
        const exports=x=>api.closedPlans(x).flatMap(plan=>plan.rows.flatMap(row=>row.bank?.entryPoints??[]));
        assert.ok(exports(delayed).includes(thumb+1));
        for(const [site,op] of [
            [export0+2,0x2701], // MOVS clobbers R7
            [export0+4,0x46a7], // high MOV clobbers R7
            [export0+6,0xe000], // control flow
            [export0+6,0x6018], // memory write is not register-only
            [thunk,0x4730],     // veneer reads R6
        ]){
            const bad=Buffer.from(delayed);put(bad,site,op);
            assert.ok(!exports(bad).includes(thumb+1));
        }
        const outside=Buffer.from(delayed);outside.writeUInt32LE(thumb+65,ptr);
        assert.ok(!exports(outside).includes(thumb+1));
    }
    const large=Buffer.alloc(0x5000);b.copy(large);
    large.writeUInt32LE(ROM+0x1600,table);
    large.writeUInt32LE(0x84000801,table+8);
    b.copy(large,0x1600,source0,source0+64);
    large.writeUInt32LE(ROM+0x4000,table+12);
    large.copy(large,0x4000,source1,source1+64);
    // Make the RAM banks disjoint; diagnostic sizing must not be mistaken for
    // approval to translate the large image.
    if(arm<thumb&&arm+0x2004>thumb)throw Error("fixture overlaps");
    const [largeCandidate]=api.audit(large).ramCodeCandidates;
    assert.equal(largeCandidate.status,"candidate-with-decoded-control-flow");
    assert.equal(largeCandidate.withinTranslationSizeLimit,false);
    assert.deepEqual(api.closedPlans(large),[]);
    assert.equal(api.proveArmStartupBanks(b).length,0);
    for(const tweak of [x=>x.writeUInt32LE(arm+4,table+16),x=>{x.writeUInt32LE(1,fill);x.writeUInt32LE(0x84000004,table+32);},
        x=>x.writeUInt32LE(0xe12fff14,source0+8)]){
        const bad=Buffer.from(b);tweak(bad);assert.equal(api.closedPlans(bad).length,0);
    }
    if(i){
        for(const mutate of [
            x=>x.writeUInt32LE(0xe1a0e001,entry+24),
            x=>x.writeUInt16LE(0x4700,export0+2),
            x=>x.writeUInt32LE(arm+1,export0+4)]){
            const bad=Buffer.from(b);mutate(bad);
            assert.equal(api.closedPlans(bad).length,0);
        }
    }
    fs.writeFileSync(`${dir}/crt-ram-${i}.gba`,b);
    fs.writeFileSync(`${dir}/crt-ram-${i}.expect`,[arm,thumb,zero,0x39+i,0x72+i,0x6543+i,Number(literalTail)].join(" ")+"\n");
}
