"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),api=require("../cpuset-bank-audit");
const ROM=0x08000000;
for(const [id,copy,wrapper,src,dest] of [[0,0x220,0x340,0x400,0x03002100],[1,0x260,0x200,0x500,0x03002c00]]){
    const b=Buffer.alloc(2048),h=(p,v)=>b.writeUInt16LE(v,p),w=(p,v)=>b.writeUInt32LE(v>>>0,p);
    let pool=copy+24;
    const literal=(p,rd,value)=>{
        h(p,0x4800|(rd<<8)|((pool-((p+4)&~3))/4));
        w(pool,value);pool+=4;
    };
    literal(copy-12,0,ROM+src+1);
    h(copy-10,0x2102);h(copy-8,0x4249);h(copy-6,0x4008);
    literal(copy-4,1,dest);literal(copy-2,2,0x04000008);
    const d=wrapper-copy-4;
    h(copy,0xf000|((d>>12)&2047));h(copy+2,0xf800|((d>>1)&2047));
    h(wrapper,0xdf0b);h(wrapper+2,0x4770);
    // Scope: a Thumb conditional path returns; the other invokes an
    // ARM leaf through ADR + BX and reads exactly one data word.
    h(src,0x2800);h(src+2,0xd001);h(src+4,0xa102);h(src+6,0x4708);
    h(src+8,0x4770);
    w(src+16,0xe59f0000);w(src+20,0xe12fff1e);w(src+24,0x02023456);
    const plan=api.inspect(b,copy);
    assert.deepEqual(plan,{source:ROM+src,dest,bytes:32,control:0x04000008,
        call:ROM+copy,link:ROM+copy+5,wrapper:ROM+wrapper});
    const result=api.classify(b,plan);
    assert.deepEqual(result.entries,[dest+1,dest+9,dest+16]);
    assert.deepEqual(result.stateChanges,[dest+6]);
    assert.deepEqual(result.findings,[]);
    assert.equal(result.reachableCodeBytes,18);
    assert.equal(result.literalBytes,4);
    assert.equal(result.unclassifiedBytes,10);
    assert.equal(api.audit(b).length,1);
    for(const alter of [
        x=>x.writeUInt16LE(0x4248,copy-8),
        x=>x.writeUInt16LE(0x4778,wrapper+2),
        x=>x.writeUInt32LE(0x05000008,copy+32),
        x=>x.writeUInt32LE(0x03007ff8,copy+28),
        x=>x.writeUInt32LE(ROM+src,copy+24),
    ]){
        const bad=Buffer.from(b);alter(bad);assert.equal(api.inspect(bad,copy),null);
    }
    const bad=Buffer.from(b);bad.writeUInt16LE(0x4710,src+6);
    assert.deepEqual(api.classify(bad,plan).unresolved,[dest+7]);
    // Unlike a nonempty POP of only low registers, the empty form loads
    // a target from SP. A copied-code proof must not follow that fallthrough.
    const emptyPop=Buffer.from(b);emptyPop.writeUInt16LE(0xbc00,src+8);
    const unknownExit=api.classify(emptyPop,plan,true);
    assert(unknownExit.findings.includes("control Thumb indirecto"));
    assert(!unknownExit.instructions.some(x=>x.offset===10));
    assert.equal(api.installable(emptyPop).length,0);
    const both=Buffer.from(b);
    both.writeUInt32LE(0xe28f0001,src+16);both.writeUInt32LE(0xe12fff10,src+20);
    both.writeUInt16LE(0x4770,src+24);
    const returnThumb=api.classify(both,plan);
    assert.deepEqual(returnThumb.stateChanges,[dest+6,dest+20]);
    assert.deepEqual(returnThumb.entries,[dest+1,dest+9,dest+16,dest+25]);
    assert.deepEqual(returnThumb.findings,[]);
    assert.equal(api.installable(b).length,1);
    const loop=Buffer.from(b),t=(p,v)=>loop.writeUInt16LE(v,src+p);
    loop.fill(0,src,src+32);
    t(0,0xf000);t(2,0xf806); // BL to +16
    t(4,0x4780);              // invalid v4T, must not be decoded unless reachable
    if(id){
        t(16,0x4778);         // Thumb BX PC to an ARM loop
        loop.writeUInt32LE(0xeafffffe,src+20);
    }else{
        t(16,0x2751);t(18,0x2f51);t(20,0xd0fd);t(22,0xe7fc);
    }
    const proved=api.classify(loop,plan,true);
    assert.deepEqual(proved.nonReturningCalls,[{site:dest,target:dest+16,isa:"Thumb"}]);
    assert.deepEqual(proved.findings,[]);
    assert(!proved.instructions.some(x=>x.offset===4));
    const independent=api.classify(loop,{...plan,entryPoints:[dest+1,dest+5]});
    assert(independent.findings.includes("opcode no traducido"));
    const returns=Buffer.from(loop);
    if(id)returns.writeUInt32LE(0xe12fff1e,src+20);
    else returns.writeUInt16LE(0x4770,src+22);
    assert.deepEqual(api.classify(returns,plan).nonReturningCalls,[]);
    assert(api.classify(returns,plan).findings.includes("opcode no traducido"));
    const arm=Buffer.from(b);
    arm.fill(0,src,src+32);
    arm.writeUInt32LE(0xeb000002,src); // BL to +16
    arm.writeUInt32LE(0xe12fff1e,src+4);
    arm.writeUInt32LE(0xeafffffe,src+16);
    const armPlan={...plan,thumbEntry:false},closedArm=api.classify(arm,armPlan,true);
    assert.deepEqual(closedArm.nonReturningCalls,[{site:dest,target:dest+16,isa:"ARM"}]);
    assert.deepEqual(closedArm.instructions.map(x=>x.offset),[0,16]);
    const emptyArm=Buffer.from(arm);emptyArm.writeUInt32LE(0xe8bd0000,src);
    const dynamicArm=api.classify(emptyArm,armPlan,true);
    assert(dynamicArm.findings.includes("control ARM indirecto"));
    assert.deepEqual(dynamicArm.instructions.map(x=>x.offset),[0]);
    assert.deepEqual(dynamicArm.unresolved,[dest]);
    arm.writeUInt32LE(0x0b000002,src); // BLEQ: still falls through if not taken
    assert(api.classify(arm,armPlan,true).instructions.some(x=>x.offset===4));
    arm.writeUInt32LE(0xeaffffff,src+16); // branch to +20; if it escapes, not proved
    arm.writeUInt32LE(0xea000020,src+20);
    assert.deepEqual(api.classify(arm,armPlan).nonReturningCalls,[]);
    // Independently relocate this test into each installed bank. Every
    // empty Thumb LDM reads an unknown PC; the following bytes may be data.
    for(let rn=0;rn<8;rn++){
        const emptyThumb=Buffer.from(b);
        emptyThumb.writeUInt16LE(0xc800|(rn<<8),src);
        emptyThumb.writeUInt16LE(0x2201,src+2);
        emptyThumb.writeUInt16LE(0x4770,src+4);
        const open=api.classify(emptyThumb,plan,true);
        assert(open.findings.includes("control Thumb indirecto"),"empty LDM R"+rn);
        assert.deepEqual(open.instructions.map(x=>x.offset),[0]);
        assert.deepEqual(open.unresolved,[dest|1]);
        emptyThumb.writeUInt16LE(0xc801|(rn<<8),src);
        const ordinary=api.classify(emptyThumb,plan,true);
        assert.deepEqual(ordinary.findings,[]);
        assert.deepEqual(ordinary.instructions.map(x=>x.offset),[0,2,4]);
    }
    // All four address modes, with and without writeback: empty LDM
    // transfers PC, whereas empty STM stores PC and follows through.
    for(const mode of [0,0x00800000,0x01000000,0x01800000])for(const wb of [0,0x00200000]){
        const x=Buffer.from(arm);
        x.writeUInt32LE(0xe12fff1e,src+4);
        for(const [op,stops] of [[0xe8110000,true],[0xe8010000,false],[0x08110000,false],[0xf8110000,false]]){
            x.writeUInt32LE((op|mode|wb)>>>0,src);
            const model=api.classify(x,armPlan,true);
            assert.deepEqual(model.instructions.map(i=>i.offset),stops?[0]:[0,4]);
            const canLoad=(op>>>28)!==15&&(op&0x00100000)!==0;
            assert.deepEqual(model.unresolved,canLoad?[dest]:[]);
        }
    }
    // Predication retains both edges; NV cannot perform a memory access
    // or consume a literal. Nonempty LDM via a general base is not a return.
    for(const [op,pending,literals] of [
        [0xf12fff13,false,[]],[0xf591f000,false,[]],[0xf59ff000,false,[]],
        [0xf5910000,false,[]],[0xf1a0f003,false,[]],[0x1591f000,true,[]],
        [0x159ff000,true,[8]],[0x18b18003,true,[]]
    ]){
        const x=Buffer.from(arm);
        x.writeUInt32LE(op>>>0,src);x.writeUInt32LE(0xe12fff1e,src+4);
        const model=api.classify(x,armPlan,true);
        assert.deepEqual(model.instructions.map(i=>i.offset),[0,4]);
        assert.deepEqual(model.unresolved,pending?[dest]:[],"opcode "+op.toString(16));
        assert.deepEqual(model.literals,literals);
        assert.equal(model.findings.length>0,pending);
    }
    // BX PC reads the relocated ARM PC (+8), not the previous producer
    // or source-ROM address. Preserve the predicate and reject escaping.
    for(const [cc,offsets] of [[0xe,[0,8]],[0x1,[0,4,8]],[0xf,[0,4]]]){
        const x=Buffer.from(arm);
        x.writeUInt32LE(((cc<<28)|0x012fff1f)>>>0,src);
        x.writeUInt32LE(0xe12fff1e,src+4);
        x.writeUInt32LE(0xe12fff1e,src+8);
        const cfg=api.classify(x,armPlan,true);
        assert.deepEqual(cfg.instructions.map(z=>z.offset).sort((a,b)=>a-b),offsets);
        assert.deepEqual(cfg.findings,[]);
        if(cc!==0xf)assert.ok(cfg.entries.includes(dest+8));
        const clipped=api.classify(x,{...armPlan,bytes:8},true);
        assert.equal(clipped.findings.includes("destino fuera del banco"),cc!==0xf);
    }
    if(process.argv[2]){
        const ret=copy+14;
        w(0,0xea00002e);b[0xb2]=0x96;
        w(0xc0,0xe59f0000);w(0xc4,0xe12fff10);w(0xc8,ROM+copy-11);
        litCaller();
        function litCaller(){
            literal(copy+4,3,ROM+ret+1);h(copy+6,0x469e);
            literal(copy+8,4,dest+1);h(copy+10,0x2001);h(copy+12,0x4720);
            h(ret,0x2749);h(ret+2,0xe7fe);
        }
        fs.writeFileSync(`${process.argv[2]}/cpuset-bank-${id}.gba`,b);
        fs.writeFileSync(`${process.argv[2]}/cpuset-bank-${id}.expect`,dest+"\n");
        const tagged=Buffer.from(b),tag=1+2*id,target=20+2*id;
        tagged.fill(0,src,src+32);
        [0xa204,0x3200|tag,0x4710].forEach((v,i)=>tagged.writeUInt16LE(v,src+2*i));
        tagged.writeUInt16LE(0x2062+id,src+target);
        tagged.writeUInt16LE(0x4770,src+target+2);
        assert.deepEqual(api.installable(tagged)[0].instructions.map(ins=>ins.offset),[0,2,4,target,target+2]);
        fs.writeFileSync(`${process.argv[2]}/cpuset-tagged-${id}.gba`,tagged);
        fs.writeFileSync(`${process.argv[2]}/cpuset-tagged-${id}.expect`,[dest,"tagged",target,0x62+id].join(" ")+"\n");
        const literalBranch=Buffer.from(b);
        literalBranch.fill(0,src,src+32);
        literalBranch.writeUInt16LE(0x4b06,src);          // LDR r3,[PC,#24], pool +28
        literalBranch.writeUInt16LE(0x4718,src+2);         // BX r3
        literalBranch.writeUInt32LE(0xe3a00067+id,src+16);
        literalBranch.writeUInt32LE(0xe12fff1e,src+20);
        literalBranch.writeUInt32LE(dest+16,src+28);
        assert.deepEqual(api.installable(literalBranch)[0].guardedCalls,[{offset:2,reg:3,target:dest+16}]);
        fs.writeFileSync(`${process.argv[2]}/cpuset-literal-${id}.gba`,literalBranch);
        fs.writeFileSync(`${process.argv[2]}/cpuset-literal-${id}.expect`,[dest,"literal",0x67+id].join(" ")+"\n");
        const movePc=Buffer.from(b),site=id*2,pcLanding=site+4;
        movePc.fill(0,src,src+32);
        movePc.writeUInt16LE(0x46c0,src);
        movePc.writeUInt16LE(0x46ff,src+site);
        movePc.writeUInt16LE(0x24ee,src+site+2);
        movePc.writeUInt16LE(0x2072+id,src+pcLanding);
        movePc.writeUInt16LE(0x4770,src+pcLanding+2);
        assert(!api.installable(movePc)[0].instructions.some(ins=>ins.offset===site+2));
        fs.writeFileSync(`${process.argv[2]}/cpuset-movpc-${id}.gba`,movePc);
        fs.writeFileSync(`${process.argv[2]}/cpuset-movpc-${id}.expect`,[dest,"movpc",pcLanding,0x72+id].join(" ")+"\n");
        const pcRelative=Buffer.from(b),opSite=id?20:8,pcCase=id?12:24;
        pcRelative.fill(0,src,src+32);
        pcRelative.writeUInt16LE(0x4778,src);
        const armWord=(at,op)=>pcRelative.writeUInt32LE(op>>>0,src+at);
        armWord(4,0xe3500001); // CMP r0,#1
        if(id)armWord(8,0xea000001); // enter the backwards switch at +20
        armWord(opSite,id?0x124ff010:0x128ff008);
        armWord(opSite+4,0xe3a00021);armWord(opSite+8,0xe12fff1e);
        armWord(pcCase,0xe3a00043);armWord(pcCase+4,0xe12fff1e);
        assert(api.installable(pcRelative)[0].instructions.some(ins=>ins.offset===pcCase&&!ins.thumb));
        fs.writeFileSync(`${process.argv[2]}/cpuset-armpc-${id}.gba`,pcRelative);
        fs.writeFileSync(`${process.argv[2]}/cpuset-armpc-${id}.expect`,[dest,"armpc",pcCase,ROM+ret+1].join(" ")+"\n");
        const predBx=Buffer.from(b),predSite=id?16:8,predDest=id?4:24,predArm=id?12:4;
        predBx.fill(0,src,src+32);
        const pbH=(at,op)=>predBx.writeUInt16LE(op,src+at),pbW=(at,op)=>predBx.writeUInt32LE(op>>>0,src+at);
        if(id){pbH(0,0xe002);pbH(8,0x4778);}else pbH(0,0x4778);
        pbW(predArm,0xe3500001);
        const delta=Math.abs(predDest+1-predSite-8);
        pbW(predSite,(id?0xe24f2000:0xe28f2000)|delta);
        pbW(predSite+4,0x112fff12);pbW(predSite+8,0xe3a00025);pbW(predSite+12,0xe12fff1e);
        pbH(predDest,0x2047);pbH(predDest+2,0x4770);
        assert(api.installable(predBx)[0].instructions.some(ins=>ins.offset===predDest&&ins.thumb));
        fs.writeFileSync(`${process.argv[2]}/cpuset-predbx-${id}.gba`,predBx);
        fs.writeFileSync(`${process.argv[2]}/cpuset-predbx-${id}.expect`,[dest,"predbx",predDest,ROM+ret+1].join(" ")+"\n");
        const exception=Buffer.from(b);
        exception.fill(0,src,src+32);
        exception.writeUInt16LE(0x4778,src);
        exception.writeUInt32LE(0xe3500001,src+4); // CMP r0,#1 (cold takes the ordinary exit)
        exception.writeUInt32LE(0x18fd8001,src+8); // LDMNEIA sp!,{r0,pc}^
        exception.writeUInt32LE(0xe12fff1e,src+12);
        assert.deepEqual(api.installable(exception)[0].exceptionReturns,[{site:dest+8,
            condition:1,baseReg:13,writeback:true,registerMask:0x8001,
            modeSource:"SPSR",targetSource:"memory",proof:"unproved"}]);
        fs.writeFileSync(`${process.argv[2]}/cpuset-exception-${id}.gba`,exception);
        fs.writeFileSync(`${process.argv[2]}/cpuset-exception-${id}.expect`,[dest,"exception"].join(" ")+"\n");
        const addPc=Buffer.from(b),addSite=2+id*2,addDelta=8+id*3,addTarget=addSite+4+(addDelta&~1);
        addPc.fill(0,src,src+32);
        const addH=(at,op)=>addPc.writeUInt16LE(op,src+at);
        if(id)addH(0,0x46c0);
        addH(addSite-2,0x2300|addDelta);addH(addSite,0x449f);
        addH(addSite+2,0x24ee);addH(addTarget,0x2068+id);addH(addTarget+2,0x4770);
        assert(api.installable(addPc)[0].instructions.some(ins=>ins.offset===addTarget&&ins.thumb));
        assert(!api.installable(addPc)[0].instructions.some(ins=>ins.offset===addSite+2));
        fs.writeFileSync(`${process.argv[2]}/cpuset-addpc-${id}.gba`,addPc);
        fs.writeFileSync(`${process.argv[2]}/cpuset-addpc-${id}.expect`,[dest,"addpc",addTarget,0x68+id,addDelta].join(" ")+"\n");
        const regPc=Buffer.from(b),rm=id?8:6,amount=id?1:2;
        regPc.fill(0,src,src+32);
        regPc.writeUInt16LE(0x4778,src);
        const rp=(at,op)=>regPc.writeUInt32LE(op>>>0,src+at);
        rp(4,0xe3500001);rp(8,0xe3a00000|rm<<12|(4>>>amount));
        rp(12,0x108ff000|amount<<7|rm); // ADDNE pc,pc,Rm,LSL #amount
        rp(16,0xe3a00021);rp(20,0xe12fff1e);
        rp(24,0xe3a00043);rp(28,0xe12fff1e);
        assert(api.installable(regPc)[0].instructions.some(ins=>ins.offset===24&&!ins.thumb));
        fs.writeFileSync(`${process.argv[2]}/cpuset-regpc-${id}.gba`,regPc);
        fs.writeFileSync(`${process.argv[2]}/cpuset-regpc-${id}.expect`,[dest,"armpc",24,ROM+ret+1].join(" ")+"\n");
        const alias=Buffer.from(b),aliasReg=id?11:1;
        alias.fill(0,src,src+32);
        alias.writeUInt16LE(0x4670|(aliasReg&7)|((aliasReg&8)<<4),src);
        alias.writeUInt16LE(0x4700|(aliasReg<<3),src+2);
        alias.writeUInt16LE(0x24ee,src+4); // canary if real BX fell through
        assert.deepEqual(api.installable(alias)[0].instructions.map(i=>i.offset),[0,2]);
        fs.writeFileSync(`${process.argv[2]}/cpuset-alias-${id}.gba`,alias);
        fs.writeFileSync(`${process.argv[2]}/cpuset-alias-${id}.expect`,[dest,"alias",aliasReg,ROM+ret+1].join(" ")+"\n");
        const literalThumb=Buffer.from(literalBranch),litTarget=id?18:16;
        literalThumb.fill(0,src+16,src+24);
        literalThumb.writeUInt16LE(0x2078+id,src+litTarget);
        literalThumb.writeUInt16LE(0x4770,src+litTarget+2);
        literalThumb.writeUInt32LE((dest+litTarget)|1,src+28);
        assert.deepEqual(api.installable(literalThumb)[0].guardedCalls,[{offset:2,reg:3,target:(dest+litTarget)|1}]);
        fs.writeFileSync(`${process.argv[2]}/cpuset-literal-thumb-${id}.gba`,literalThumb);
        fs.writeFileSync(`${process.argv[2]}/cpuset-literal-thumb-${id}.expect`,[dest,"literalThumb",litTarget,0x78+id].join(" ")+"\n");
        const armLit=Buffer.from(b),raw=(dest+24)|id;
        armLit.fill(0,src,src+40);
        const alw=(at,op)=>armLit.writeUInt32LE(op>>>0,src+at);
        armLit.writeUInt16LE(0x4778,src);
        alw(4,0xe3500001);alw(8,0xe59f2014);alw(12,0x112fff12); // LDR r2; BXNE r2
        alw(16,0xe3a00029);alw(20,0xe12fff1e);
        if(id){
            armLit.writeUInt16LE(0x204b,src+24);armLit.writeUInt16LE(0x4770,src+26);
        }else{alw(24,0xe3a0004b);alw(28,0xe12fff1e);}
        alw(36,raw);
        const ctrlAt=(copy&~3)+(b.readUInt16LE(copy-2)&255)*4;
        armLit.writeUInt32LE(0x0400000a,ctrlAt);
        assert.deepEqual(api.installable(armLit)[0].guardedCalls,[{offset:12,reg:2,target:raw,condition:1}]);
        fs.writeFileSync(`${process.argv[2]}/cpuset-armlit-${id}.gba`,armLit);
        fs.writeFileSync(`${process.argv[2]}/cpuset-armlit-${id}.expect`,[dest,"armlit",raw,ROM+ret+1].join(" ")+"\n");
        const movLoop=Buffer.from(b),movEntry=16+2*id;
        movLoop.fill(0,src,src+32);
        const ml=(at,op)=>movLoop.writeUInt16LE(op,src+at);
        ml(0,0xf000);ml(2,0xf800|((movEntry-4)>>1));ml(4,0x4780);
        ml(movEntry,0x46ff);ml(movEntry+2,0x4780);ml(movEntry+4,0xe7fc);
        assert.deepEqual(api.installable(movLoop)[0].instructions.map(i=>i.offset),[0,movEntry,movEntry+4]);
        fs.writeFileSync(`${process.argv[2]}/cpuset-movloop-${id}.gba`,movLoop);
        fs.writeFileSync(`${process.argv[2]}/cpuset-movloop-${id}.expect`,[dest,"movloop",movEntry].join(" ")+"\n");
        const movLit=Buffer.from(literalThumb),movAddress=dest+litTarget;
        movLit.writeUInt16LE(0x469f,src+2); // MOV PC,r3, not BX
        movLit.writeUInt32LE(movAddress|id,src+28);
        assert.deepEqual(api.installable(movLit)[0].guardedCalls,[{offset:2,reg:3,targets:[movAddress,movAddress|1]}]);
        fs.writeFileSync(`${process.argv[2]}/cpuset-mov-lit-${id}.gba`,movLit);
        fs.writeFileSync(`${process.argv[2]}/cpuset-mov-lit-${id}.expect`,[dest,"movLit",litTarget,0x78+id].join(" ")+"\n");
        b.copy(loop,0,0,src);
        fs.writeFileSync(`${process.argv[2]}/cpuset-closed-loop-${id}.gba`,loop);
        fs.writeFileSync(`${process.argv[2]}/cpuset-closed-loop-${id}.expect`,[dest,id+1].join(" ")+"\n");
    }
}
console.log("PASS dos productores CpuSet, ARM/Thumb, literales y límites");

// A typed frame may leave an unsupported error edge, but the saved-link
// proof must still close over every path that can reach the real epilogue.
for(const [source,dest] of [[0x270,0x03004000],[0x582,0x03005102]]){
    const rom=Buffer.alloc(0xa00);
    const frame=[0xb5f0,0x4657,0x46de,0x464e,0x4645,0xb5e0,0xb08b,0x2800,0xd00b,0x46c0,
        0xb00b,0xbcf0,0x46bb,0x46b2,0x46a9,0x46a0,0xbcf0,0xbc01,0x4700];
    frame.forEach((v,i)=>rom.writeUInt16LE(v,source+2*i));
    const outside=source+42;
    rom.writeUInt16LE(0xb400,outside); // deliberately untyped branch exit
    const bytes=2*frame.length,entry=dest|1,bounds={base:0,bytes,calls:[],frameBounds:true},
        bank={source:ROM+source,dest,bytes:64,entryPoints:[entry]};
    const inspect=(b=rom,change={})=>api.classify(b,{...bank,clippedText:bounds,...change},true);
    const good=inspect();
    assert.deepEqual(good.findings,[]);
    assert.deepEqual(good.unresolved,[(dest+42)|1]);
    assert.ok(good.instructions.some(x=>x.offset===36&&x.thumb));
    assert.ok(good.instructions.every(x=>x.offset<bytes));
    assert.ok(inspect(rom,{clippedText:{...bounds,frameBounds:false}}).findings.length);
    const clobber=Buffer.from(rom);
    clobber.writeUInt16LE(0x9013,source+18); // overwrite saved return word
    assert.ok(inspect(clobber).findings.length);
    const alternate=inspect(rom,{entryPoints:[entry,(dest+20)|1]});
    assert.ok(alternate.findings.length);
}
console.log("PASS bounded copied Thumb frames retain strict error edges and reject saved-link interference");
