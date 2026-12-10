"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {spawnSync}=require("node:child_process");
const {analyze}=require("../rooted-rom-cfg");
function files(dir,sub=""){
    return fs.readdirSync(path.join(dir,sub),{withFileTypes:true}).flatMap(entry=>{
        const p=path.join(sub,entry.name);
        return entry.isDirectory()?files(dir,p):[p];
    }).sort();
}

const BOOT=0x08000000;
const stamp=p=>"  /* 0x"+p.toString(16)+": independent fixture */";
function fixture(offset,{branch="conditional",negativePool=false}={}){
    const rom=Buffer.alloc(0x1000),base=BOOT+offset,a=p=>base+p;
    const root=a(0x100),bx=root+4,pool=a(negativePool?0xe0:0x180),thumb=a(0x200),
        taken=a(0x212),resume=thumb+6,callee=a(0x240),data=a(0x260);
    const h=(p,v)=>rom.writeUInt16LE(v,p-BOOT),w=(p,v)=>rom.writeUInt32LE(v>>>0,p-BOOT);
    const armB=(p,to,cond=14,link=false)=>w(p,(cond<<28)|0xa000000|(link?0x1000000:0)|((to-p-8)>>2&0xffffff));
    const thumbB=(p,to)=>h(p,0xe000|((to-p-4)>>1&0x7ff));
    const thumbBL=(p,to)=>{
        const d=to-p-4;h(p,0xf000|(d>>12&0x7ff));h(p+2,0xf800|(d>>1&0x7ff));
    };
    const thumbBCC=(p,to)=>h(p,0xd100|((to-p-4)>>1&0xff));
    const row=(p,t,body,more={})=>({key:p+Number(t),lines:body.map(stamp),...more});
    armB(BOOT,root);
    const reg=negativePool?8:3;
    w(root,(negativePool?0xe51f0000:0xe59f0000)|(reg<<12)|Math.abs(pool-root-8));
    w(bx,0xe12fff10|reg);w(pool,thumb|1);
    if(branch==="conditional")thumbBCC(thumb,taken);
    if(branch==="unconditional")thumbB(thumb,taken);
    if(branch==="opaque")h(thumb,0x4700);
    if(branch==="suffix")thumbB(thumb,thumb+4);
    if(branch==="missing")thumbB(thumb,a(0x230));
    thumbBL(thumb+2,callee);
    // Deliberately unsupported continuation must not be trusted.
    h(resume,0x4770);
    thumbB(taken,taken);thumbB(callee,callee);thumbB(data,data);
    const blocks=[row(root,false,[root,bx]),row(thumb,true,[thumb,thumb+2,resume]),
        row(taken,true,[taken]),row(callee,true,[callee]),
        row(data,true,[data],{auditRoot:"pointer-scan"}),
        row(thumb+4,true,[thumb+4]),row(data+4,true,[data+4],{aliasOf:taken|1})];
    return {rom,blocks,root,bx,pool,thumb,taken,resume,callee,data,h,w,armB,thumbBCC,thumbB,row};
}
const rooted=(r,key)=>r.rootedExamples.some(e=>e.key===key);
const unresolved=(r,key,reason)=>r.unresolvedExamples.some(e=>e.key===key&&e.reason===reason);
for(const offset of [0,0x440]){
    const x=fixture(offset,{negativePool:offset!==0});
    const r=analyze(x.rom,x.root,x.blocks);
    assert.equal(r.status,"indeterminate");
    assert.equal(r.rootedSites,6);
    assert.equal(r.decodedSites,7);
    assert.equal(r.returnCandidates,1);
    assert(rooted(r,x.taken|1)&&rooted(r,x.callee|1));
    assert(!rooted(r,x.resume|1)&&!rooted(r,x.data|1));
    assert(unresolved(r,x.resume|1,"unproved-call-continuation"));
    assert.equal(r.admission,false);
    assert.equal(r.literalWords,1);
    const tail=fixture(offset,{branch:"unconditional"});
    const closed=analyze(tail.rom,tail.root,tail.blocks);
    assert.equal(closed.status,"closed-within-model");
    assert.equal(closed.rootedSites,4);
    assert(!rooted(closed,tail.callee|1));
    const gaps={opaque:["unsupported-rooted-transfer",0],suffix:["missing-decoded-entry",4],missing:["missing-decoded-entry",0x30]};
    for(const [branch,[reason,delta]] of Object.entries(gaps)){
        const f=fixture(offset,{branch}),r=analyze(f.rom,f.root,f.blocks);
        assert.equal(r.status,"indeterminate");
        assert(unresolved(r,(f.thumb+delta)|1,reason));
        assert(!rooted(r,f.callee|1));
    }
    assert.equal(analyze(x.rom,x.root+4,x.blocks).reason,"header-root");
    assert.equal(analyze(x.rom,x.root,Array(32769).fill(x.blocks[0])).reason,"inventory-budget");

    // Independent entry to the veneer BX never inherits its literal.
    const alternate=fixture(offset);
    alternate.armB(alternate.root,alternate.bx);
    const a=analyze(alternate.rom,alternate.root,alternate.blocks);
    assert(unresolved(a,alternate.bx,"unsupported-rooted-transfer"));
    assert(!rooted(a,alternate.thumb|1));

    // Predicated ARM BL has a concrete false edge as well as a call
    // hypothesis. Its existing opaque fallthrough must stay unresolved.
    const p=fixture(offset);
    p.armB(p.root,p.root+0x40,1,true);
    p.armB(p.root+0x40,p.root+0x40);
    p.blocks.push(p.row(p.root+0x40,false,[p.root+0x40]));
    const q=analyze(p.rom,p.root,p.blocks);
    assert(rooted(q,p.bx));
    assert(unresolved(q,p.bx,"unsupported-rooted-transfer"));
    assert.equal(q.returnCandidates,1);
    assert(!unresolved(q,p.bx,"unproved-call-continuation"));
}
// Independent joining paths: ARM with a positive/negative PC-relative
// literal on each predecessor; Thumb through two low registers into r9.
function diamond(offset,mode,variant){
    const x=fixture(offset,{branch:"unconditional"});
    const branch=mode==="arm"?x.root:x.thumb, a=branch+0x20,b=branch+0x40,join=branch+0x60,
        first=branch+0x80,second=branch+0xa0,leftPool=branch+0x14,rightPool=branch+0x70;
    const targetA=first|1,targetB=variant==="same"?targetA:second;
    const r=mode==="arm"?6:9;
    const p1=mode==="arm"?a:a+2,p2=mode==="arm"?b:b+2,step=mode==="arm"?4:2;
    if(mode==="arm"){
        x.armB(branch,b,1);x.armB(branch+4,a);
        x.w(a,0xe51f6000|(a+8-leftPool));
        x.w(b,variant==="unknown"?0xe1a00000:0xe59f6000|(rightPool-b-8));
        x.armB(a+4,join);x.armB(b+4,join);x.w(join,0xe12fff16);
    }else{
        const left=branch+0x30,right=branch+0x50;
        x.thumbBCC(branch,b);x.thumbB(branch+2,a);
        x.h(a,0x4a00|((left-((a+4)&~3))>>2));
        x.h(b,0x4c00|((right-((b+4)&~3))>>2));
        x.w(left,targetA);x.w(right,targetB);
        x.h(a+2,0x4691); // MOV r9,r2
        x.h(b+2,variant==="unknown"?0x46c0:0x46a1); // MOV r9,r4
        x.thumbB(a+4,join);x.thumbB(b+4,join);x.h(join,0x4748);
    }
    x.w(leftPool,targetA);x.w(rightPool,targetB);
    x.thumbB(first,first);x.armB(second,second);
    const t=mode==="thumb",rows=[
        x.row(branch,t,[branch,branch+step]),
        x.row(a,t,t?[a,p1,a+4]:[a,a+4]),x.row(b,t,t?[b,p2,b+4]:[b,b+4]),
        x.row(join,t,[join]),x.row(first,true,[first]),x.row(second,false,[second])];
    x.blocks=t?[x.blocks[0],...rows]:rows;
    return {...x,join:join|Number(t),targetA,targetB,r};
}
for(const [offset,mode] of [[0x80,"arm"],[0x500,"thumb"]]){
    for(const variant of ["distinct","same","unknown"]){
        const f=diamond(offset,mode,variant),r=analyze(f.rom,f.root,f.blocks);
        const atJoin=r.indirectExamples.filter(e=>e.from===f.join);
        assert.deepEqual(atJoin.map(e=>e.key).sort((a,b)=>a-b),
            variant==="distinct"?[f.targetA,f.targetB]:[f.targetA]);
        assert(atJoin.every(e=>e.register===f.r));
        assert(rooted(r,f.targetA));
        assert.equal(rooted(r,f.targetB),variant!=="unknown");
        assert.equal(r.status,variant==="unknown"?"indeterminate":"closed-within-model");
        assert.equal(unresolved(r,f.join,"unsupported-rooted-transfer"),variant==="unknown");
        assert.equal(r.admission,false);
    }
}
// A family can accumulate more states than the diagnostic models. It must
// stay indeterminate instead of silently accepting the first twelve values.
{
    const f=fixture(0x140),rows=[];
    for(let i=0;i<15;i++){
        const p=f.root+4*i;
        f.w(p,0x13a00000|i); // MOVNE r0,#i
        rows.push(p);
    }
    const stop=f.root+4*rows.length;
    f.armB(stop,stop);rows.push(stop);
    const r=analyze(f.rom,f.root,[f.row(f.root,false,rows)]);
    assert.equal(r.status,"indeterminate");
    assert(r.unresolvedExamples.some(e=>e.reason==="register-state-budget"));
    assert.equal(r.admission,false);
}
// The same subroutine is reached via two direct BLs. The second call
// is available only after the first reaches its own continuation.
function linkedFixture(offset,t,variant="leaf"){
    const f=fixture(offset,{branch:"unconditional"});
    const base=t?f.thumb:f.root,unit=t?2:4,first=base,after=first+4,second=base+0x20,
        done=second+4,callee=base+0x50,returnSite=callee+unit,inner=base+0x78;
    const call=(from,to)=>{
        if(!t){f.armB(from,to,14,true);return;}
        const d=to-from-4;
        f.h(from,0xf000|((d>>12)&2047));f.h(from+2,0xf800|((d>>1)&2047));
    };
    const branch=t?f.thumbB:f.armB;
    const bxLR=t?p=>f.h(p,0x4770):p=>f.w(p,0xe12fff1e);
    call(first,callee);branch(after,second);call(second,callee);branch(done,done);
    if(t)f.h(callee,0x0000); // Falls under the broad linear rule and forgets LR.
    else f.w(callee,0xe1a00000);
    if(t&&variant!=="opaque")f.h(callee,0x46c0); // Canonical NOP, no LR effect.
    bxLR(returnSite);
    const calleeRows=[callee,returnSite];
    if(variant==="nested"){
        call(callee,inner);
        calleeRows[1]=callee+4;
        bxLR(callee+4);
        bxLR(inner);
    }else if(variant==="overwrite"){
        if(t)f.h(callee,0x4686); // MOV lr,r0: r0 is not known here.
        else f.w(callee,0xe3a0e001); // MOV lr,#1: known value, not the caller.
    }else if(variant==="opaque"&&!t)f.w(callee,0xe92d4000); // STMFD is outside this model.
    const rows=[f.row(first,t,[first,after]),f.row(second,t,[second,done]),
        f.row(callee,t,calleeRows),f.row(inner,t,[inner])];
    f.blocks=t?[f.blocks[0],...rows]:rows;
    return {...f,first,second,after,done,callee,returnSite,inner};
}
for(const [offset,t] of [[0x60,false],[0x490,true]]){
    const tag=p=>p|Number(t);
    const f=linkedFixture(offset,t),r=analyze(f.rom,f.root,f.blocks);
    assert.deepEqual(r.linkedReturnExamples,[
        {call:tag(f.first),from:tag(f.returnSite),key:tag(f.after),kind:"direct-bl-to-bx-lr"},
        {call:tag(f.second),from:tag(f.returnSite),key:tag(f.done),kind:"direct-bl-to-bx-lr"}
    ]);
    assert.equal(r.status,"closed-within-model");
    assert.equal(r.admission,false);
    assert(rooted(r,tag(f.done)));
    for(const variant of ["opaque","overwrite","nested"]){
        const x=linkedFixture(offset,t,variant),q=analyze(x.rom,x.root,x.blocks);
        assert.equal(q.status,"indeterminate");
        assert(!q.linkedReturnExamples.some(e=>e.call===tag(x.first)));
        assert(unresolved(q,tag(x.after),"unproved-call-continuation"));
        assert(!rooted(q,tag(x.done)));
        if(variant==="nested")assert(q.linkedReturnExamples.some(e=>e.from===tag(x.inner)));
    }
    // Removing the LR dispatcher's decoder receipt must not turn the
    // encoded instruction into a new root: reports stay diagnostic-only.
    const missing={...f,blocks:f.blocks.map(b=>b.key===tag(f.callee)?{...b,lines:[stamp(f.callee)]}:b)};
    const q=analyze(missing.rom,missing.root,missing.blocks);
    assert.equal(q.linkedReturnEdges,0);
    assert(unresolved(q,tag(f.returnSite),"missing-decoded-entry"));
}
// Original BL keeps its mode-tagged return address across a literal BX
// veneer. The target makes an explicit unshifted copy and branches via it.
function mixedLink(offset,thumbCaller,variant){
    const f=fixture(offset,{branch:"unconditional"});
    const {root,h,w,armB,row}=f,call=thumbCaller?root+0x100:root,done=call+4,
        veneer=call+0x20,veneerPool=veneer+0xc,callee=root+0x180,
        reg=thumbCaller?2:6,copyUnit=thumbCaller?4:2,ret=callee+copyUnit*(variant?2:1);
    let entry=[];
    if(thumbCaller){
        w(root,0xe59f3000);w(root+4,0xe12fff13);w(root+8,call|1);
        entry=[row(root,false,[root,root+4])];
        const d=veneer-call-4;
        h(call,0xf000|((d>>12)&2047));h(call+2,0xf800|((d>>1)&2047));
        f.thumbB(done,done);
        h(veneer,0x4b02);h(veneer+2,0x4718);w(veneerPool,callee);
        w(callee,0xe1a0000e|(reg<<12));  // MOV r2,lr
        if(variant==="overwrite")w(callee+4,0xe3a00007|(reg<<12));
        if(variant==="equal-literal"){
            w(callee+4,0xe59f0004|(reg<<12));w(callee+16,done|1);
        }
        w(ret,0xe12fff10|reg);
    }else{
        armB(call,veneer,14,true);armB(done,done);
        w(veneer,0xe59f3004);w(veneer+4,0xe12fff13);w(veneerPool,callee|1);
        h(callee,0x4670|reg); // MOV r6,lr
        if(variant==="overwrite")h(callee+2,0x2007|(reg<<8));
        if(variant==="equal-literal"){
            h(callee+2,0x4802|(reg<<8));w(callee+12,done);
        }
        h(ret,0x4700|(reg<<3));
    }
    const tag=(p,t)=>p|Number(t);
    return {...f,call:tag(call,thumbCaller),done:tag(done,thumbCaller),ret:tag(ret,!thumbCaller),
        blocks:[...entry,row(call,thumbCaller,[call,done]),row(veneer,thumbCaller,[veneer,veneer+(thumbCaller?2:4)]),
            row(callee,!thumbCaller,variant?[callee,callee+copyUnit,ret]:[callee,ret])]};
}
for(const [offset,thumbCaller] of [[0,false],[0x440,true]]){
    const f=mixedLink(offset,thumbCaller),r=analyze(f.rom,f.root,f.blocks);
    assert.deepEqual(r.linkedReturnExamples,[{call:f.call,from:f.ret,key:f.done,kind:"direct-bl-to-bx-copied-link"}]);
    assert.equal(r.status,"closed-within-model");assert.equal(r.admission,false);
    for(const variant of ["overwrite","equal-literal"]){
        const x=mixedLink(offset,thumbCaller,variant),q=analyze(x.rom,x.root,x.blocks);
        assert.equal(q.linkedReturnEdges,0);
        assert.equal(rooted(q,x.done),variant==="equal-literal");
        if(variant==="overwrite")assert(unresolved(q,x.done,"unproved-call-continuation"));
    }
}
// No-exchange PC writes have different mode and alignment semantics from
// BX. ADR uses the aligned PC base, even when the ADR itself is in the
// second halfword of a word. Require an independently emitted target site.
function movPc(offset,t,variant="known",phase=0){
    const f=fixture(offset,{branch:"unconditional"}),p=t?f.thumb:f.root,unit=t?2:4,
        producer=p+(1+phase)*unit,to=p+0x50,mov=producer+unit,after=mov+unit,reg=t?4:7;
    const raw=t?to:to|3;
    if(t){
        f.thumbBCC(p,to); // independent emitted target; does not confer proof at MOV.
        if(phase)f.h(p+2,0x46c0);
        f.h(producer,variant==="unknown"?0x46c0:0xa400|((to-((producer+4)&~3))>>2));
        f.h(mov,0x4687|(reg<<3));f.thumbB(to,to);
    }else{
        f.armB(p,to,1);
        const pool=p+0x38;
        f.w(producer,variant==="unknown"?0xe1a00000:0xe59f7000|(pool-producer-8));
        f.w(pool,raw);
        f.w(mov,(variant==="movs"?0x11b0f000:variant==="shifted"?0x11a0f080:0x11a0f000)|reg);
        f.armB(after,after);f.armB(to,to);
    }
    const addresses=[p,...(phase?[p+unit]:[]),producer,mov,...(t?[]:[after])];
    const rows=[f.row(p,t,addresses),f.row(to,t,[to])];
    return {...f,mov:mov|Number(t),after,target:to|Number(t),raw,reg,
        blocks:t?[f.blocks[0],...rows]:rows};
}
for(const [offset,t,phase] of [[0xc0,false,0],[0x440,true,0],[0x480,true,1]]){
    const f=movPc(offset,t,"known",phase),r=analyze(f.rom,f.root,f.blocks);
    assert.deepEqual(r.indirectExamples.filter(e=>e.from===f.mov),
        [{from:f.mov,key:f.target,register:f.reg,operand:f.raw,mechanism:"mov-pc"}]);
    assert.equal(r.status,"closed-within-model");assert.equal(r.admission,false);
    if(!t)assert(rooted(r,f.after)); // conditional false path also modeled
    for(const variant of t?["unknown"]:["unknown","movs","shifted"]){
        const x=movPc(offset,t,variant,phase),q=analyze(x.rom,x.root,x.blocks);
        assert(unresolved(q,x.mov,"unsupported-rooted-transfer"));
        assert(!q.indirectExamples.some(e=>e.from===x.mov));assert.equal(q.status,"indeterminate");
    }
}
for(const [offset,t] of [[0x60,false],[0x490,true]]){
    const f=linkedFixture(offset,t);
    if(t)f.h(f.returnSite,0x46f7); // MOV pc,lr
    else f.w(f.returnSite,0xe1a0f00e);
    const r=analyze(f.rom,f.root,f.blocks),tag=p=>p|Number(t);
    assert.deepEqual(r.linkedReturnExamples,[
        {call:tag(f.first),from:tag(f.returnSite),key:tag(f.after),kind:"direct-bl-to-mov-pc"},
        {call:tag(f.second),from:tag(f.returnSite),key:tag(f.done),kind:"direct-bl-to-mov-pc"}
    ]);
    assert.equal(r.status,"closed-within-model");
}
{
    // A mixed-mode transfer must use BX for an interworking return.
    const f=mixedLink(0,false),pc=f.ret&~1;
    f.h(pc,0x46b7); // MOV pc,r6, raw BL link is a word-aligned ARM address.
    const r=analyze(f.rom,f.root,f.blocks);
    assert.equal(r.linkedReturnEdges,0);
    assert(r.indirectExamples.some(e=>e.from===f.ret&&e.key===(f.done|1)&&e.operand===f.done));
    assert(unresolved(r,f.done,"unproved-call-continuation"));
}
// Local-label address production without a literal pool at the producer.
// Vary ISA, direction, register, placement and immediate-field shape.
function armPcRead(offset,variant="always"){
    const f=fixture(offset),producer=f.root+4,xfer=producer+4,target=producer+8;
    // Seed the target with original executable code on a different path so
    // the diagnostic can inspect it without any admission or pointer sweep.
    f.armB(f.root,target,0); // BEQ
    const op={always:0xe1a0300f,predicated:0x11a0300f,shifted:0xe1a0308f,
        flags:0xe1b0300f,nv:0xf1a0300f}[variant];
    f.w(producer,op); // MOV r3,pc (ARM reads producer+8)
    f.w(xfer,0xe12fff13); // BX r3
    f.armB(target,target);
    const blocks=[f.row(f.root,false,[f.root]),f.row(producer,false,[producer,xfer]),
        f.row(target,false,[target])];
    return {...f,blocks,producer,xfer,target};
}
for(const offset of [0x140,0x540]){
    for(const variant of ["always","predicated","shifted","flags","nv"]){
        const f=armPcRead(offset,variant),r=analyze(f.rom,f.root,f.blocks);
        const supported=variant==="always"||variant==="predicated";
        const edge=r.indirectExamples.find(e=>e.from===f.xfer);
        if(supported){
            assert.deepEqual(edge,{from:f.xfer,key:f.target,register:3});
            assert.equal(unresolved(r,f.xfer,"unsupported-rooted-transfer"),variant==="predicated");
        }else{
            assert.equal(edge,undefined);
            assert(unresolved(r,f.producer,"unsupported-rooted-transfer"),JSON.stringify(r));
        }
        assert.equal(r.admission,false);
        assert.equal(r.linkedReturnEdges,0);
    }
}

// The predicated literal producer either installs a second pointer or
// preserves the prior pointer; never merge these two independent paths.
function armPredLiteral(offset,variant="known"){
    const f=fixture(offset),adr=f.root+8,producer=adr+4,xfer=producer+4,
        bypass=f.root+0x28,target=f.root+0x30,
        pool=producer+8+(variant==="unaligned"?9:variant==="outside"?-168:offset?-32:32);
    f.armB(f.root,bypass,0);
    f.armB(f.root+4,target,0);
    f.w(adr,0xe28f8000|(bypass-adr-8)); // ADR r8,bypass
    const ldr=0x151f8000|(pool>=producer+8?0x00800000:0)|Math.abs(pool-(producer+8));
    f.w(producer,variant==="nv"?(ldr|0xe0000000):variant==="byte"?(ldr|0x00400000):
        variant==="writeback"?(ldr|0x00200000):ldr);
    if(variant!=="outside")f.w(pool,target);
    f.w(xfer,0xe12fff18); // BX r8
    f.armB(bypass,bypass);
    f.armB(target,target);
    const blocks=[f.row(f.root,false,[f.root,f.root+4,adr,producer,xfer]),
        f.row(bypass,false,[bypass]),f.row(target,false,[target])];
    return {...f,blocks,xfer,bypass,target,producer};
}
for(const offset of [0,0x440]){
    for(const variant of ["known","unaligned","outside","nv","byte","writeback"]){
        if(variant==="outside"&&offset)continue;
        const f=armPredLiteral(offset,variant),r=analyze(f.rom,f.root,f.blocks),
            targets=r.indirectExamples.filter(e=>e.from===f.xfer).map(e=>e.key).sort();
        if(variant==="known"){
            assert.deepEqual(targets,[f.bypass,f.target]);
            assert.equal(r.literalWords,1);
            const extended=analyze(f.rom,f.root,f.blocks,{derivedWordLoads:true});
            assert.equal(extended.derivedWordReads,1);
            assert.deepEqual(extended.indirectExamples,r.indirectExamples);
        }else if(variant==="unaligned"||variant==="outside"){
            assert.deepEqual(targets,[f.bypass]);
            assert(unresolved(r,f.producer,"unproved-arm-literal-read"),JSON.stringify(r));
        }else{
            assert.deepEqual(targets,[]);
            assert(unresolved(r,f.producer,"unsupported-rooted-transfer"),JSON.stringify(r));
        }
        assert.equal(r.admission,false);
    }
}

function adrFixture(offset,kind,variant="known"){
    const t=kind.startsWith("thumb"),f=fixture(offset),p=t?f.thumb:f.root;
    const forward=kind!=="arm-back",reg=t?(kind==="thumb-wide"?4:7):(forward?3:8);
    const unit=t?2:4,phase=kind==="thumb-narrow"?1:0,producer=p+(1+phase)*unit;
    const to=t?p+0x60:producer+8+(forward?0x100:-0x20);
    const xfer=producer+4, target=to|Number(t);
    const rows=t?[f.blocks[0]]:[];
    if(t){
        f.thumbBCC(p,to); // independently decoded original target for CLI audit
        if(phase)f.h(p+2,0x46c0);
        f.h(producer,0xa000|(reg<<8)|((to-((producer+4)&~3))>>2));
        // ADD #1 tags the pointer; narrow subtraction instead derives the
        // same pointer from a preceding label address four bytes higher.
        if(kind==="thumb-narrow")f.h(producer,0xa000|(reg<<8)|((to+4-((producer+4)&~3))>>2));
        const adjust=kind==="thumb-wide"?0x3401:0x1e00|(3<<6)|(reg<<3)|reg;
        // ADDS r4,r6,#0 uses an unknown source in the wide-layout control.
        f.h(producer+2,variant==="unaligned"?0x3402:variant==="unknown"?(0x1c04|(6<<3)):adjust);
        f.h(xfer,0x4700|(reg<<3));f.thumbB(to,to);
    }else{
        f.armB(p,to,1);
        const opcode=forward?0xe28f0000:0xe24f0000;
        const cond=variant==="predicated"?0x10000000:0xe0000000;
        const imm=forward?0xf40:0x20; // ROR(0x40,30)=0x100.
        f.w(producer,((opcode&0x0fffffff)|cond|(reg<<12)|imm)
            |(variant==="flags"?0x00100000:0));
        f.w(xfer,0xe12fff10|reg);f.armB(to,to);
    }
    if(variant==="join")f.thumbBCC(p,xfer);
    if(variant==="suffix")f.h(to,0xf800);
    rows.push(f.row(p,t,[p,...(phase?[p+2]:[]),producer,...(t?[producer+2]:[]),xfer]));
    if(variant!=="missing")rows.push(f.row(to,t,[to]));
    return {...f,blocks:rows,xfer:xfer|Number(t),target,reg,producer:producer|Number(t)};
}
const adrLayouts=[[0x80,"arm-fwd"],[0x4c0,"arm-back"],[0,"thumb-wide"],[0x3c0,"thumb-narrow"]];
for(const [offset,kind] of adrLayouts){
    const x=adrFixture(offset,kind),r=analyze(x.rom,x.root,x.blocks);
    assert.deepEqual(r.indirectExamples.filter(e=>e.from===x.xfer),[{from:x.xfer,key:x.target,register:x.reg}]);
    assert(rooted(r,x.target));assert.equal(r.status,"closed-within-model",JSON.stringify(r));
    assert.equal(r.admission,false);assert.equal(r.linkedReturnEdges,0);
}
for(const [kind,variant,reason,hasEdge] of [
    ["arm-fwd","predicated","unsupported-rooted-transfer",true],
    ["arm-fwd","flags","unsupported-rooted-transfer",false],
    ["thumb-wide","unknown","unsupported-rooted-transfer",false],
    ["thumb-wide","join","unsupported-rooted-transfer",true],
    ["thumb-wide","unaligned","unaligned-arm-literal-target",false],
    ["thumb-wide","missing","missing-decoded-entry",true],
    ["thumb-wide","suffix","missing-decoded-entry",true],
]){
    const x=adrFixture(0x40,kind,variant),r=analyze(x.rom,x.root,x.blocks);
    assert(r.unresolvedExamples.some(e=>e.reason===reason),JSON.stringify(r));
    assert.equal(r.indirectExamples.some(e=>e.from===x.xfer&&e.key===x.target),hasEdge);
    assert.equal(r.status,"indeterminate");assert.equal(r.admission,false);assert.equal(r.linkedReturnEdges,0);
    if(variant==="missing"||variant==="suffix")assert(!rooted(r,x.target));
}
// Independent tables: an aligned word is proved by numeric address, not by
// being the next literal in a familiar compiler's one exact corridor.
function tableFixture(offset,kind,variant="known"){
    const f=fixture(offset),t=kind==="thumb",p=t?f.thumb:f.root;
    const unit=t?2:4,producer=p+unit,store=producer+unit,load=store+unit,to=p+0x54;
    const pool=p+0x98,delta=t?12:kind==="arm-negative"?-12:20,base=pool-delta;
    const reg=t?5:kind==="arm-negative"?7:3,dst=2;
    const resume=load+(t?4:4),xfer=t?load+2:load,tag=p=>p|Number(t);
    const rows=t?[f.blocks[0]]:[];
    if(t){
        f.thumbBCC(p,to);
        f.h(producer,variant==="unknown"?0x46c0:0xa000|(reg<<8)|((base-((producer+4)&~3))>>2));
        f.h(store,[0x6000,0x7000,0x8000][(offset>>>5)%3]|(1<<6)|(3<<3)|dst);
        f.h(load,0x6800|((delta>>2)<<6)|(reg<<3)|dst);
        f.h(xfer,0x4700|(dst<<3));
        f.thumbB(to,to);
        if(variant==="join")f.thumbBCC(p,load);
    }else{
        f.armB(p,variant==="overlap"?pool:to,1);
        const addr=variant==="alias"?0x0a000000:base;
        const bias=addr+Number(variant==="unaligned")-producer-8;
        // Alias control uses an architecturally legal ARM rotated MOV rather
        // than a special synthetic register state.
        f.w(producer,variant==="unknown"?0xe1a00000:variant==="alias"?0xe3a00000|(reg<<12)|0x40a:
            (bias>=0?0xe28f0000:0xe24f0000)|(reg<<12)|Math.abs(bias));
        const cond=variant==="conditional"?1:14;
        f.w(store,variant==="store-writeback"?0xe5a30004:kind==="arm-negative"?0x05412001:0xe5812004);
        f.w(load,(cond<<28)|(delta>=0?0x05900000:0x05100000)|(reg<<16)|0xf000|Math.abs(delta)|
            (variant==="writeback"?0x00200000:0));
        f.armB(resume,resume);f.armB(to,to);
    }
    // ARM LDR PC aligns instead of interworking, even with an odd word.
    f.w(pool,variant==="overlap"?0xeafffffe:t?to|1:to|3);
    rows.push(f.row(p,t,[p,producer,store,load,...(t?[xfer]:[])]),f.row(to,t,[to]));
    if(!t)rows.push(f.row(resume,false,[resume]));
    if(!t&&variant==="overlap")rows.push(f.row(pool,false,[pool]));
    return {...f,blocks:rows,load:tag(load),xfer:tag(xfer),target:tag(to),resume,pool,value:t?to|1:to|3};
}
function indexedTableFixture(offset,t,variant="known"){
    const f=fixture(offset),p=t?f.thumb:f.root,step=t?2:4,baseProducer=p+step,index=baseProducer+step,
        load=index+step,xfer=t?load+2:load,resume=load+4,target=p+0x60,decoy=p+0x68,
        subtract=!t&&offset>0x300,count=subtract?3:2,shift=subtract?3:2,
        delta=t?12:count*(1<<shift)*(subtract?-1:1),
        pool=variant==="pc-base"?load+8+delta:p+0xa0,base=pool-delta;
    const tag=n=>n|Number(t),witness=pool+(subtract?-4:4),body=[p,baseProducer,index,load],
        encodedIndex=(t?12:count)+Number(variant==="unaligned");
    if(t){
        const r=offset>0x300?4:1,d=offset>0x300?r:2,b=offset>0x300?7:0;
        f.thumbBCC(p,variant==="unknown-base"?index:variant==="unknown-index"?load:target);
        f.h(baseProducer,0xa000|(b<<8)|((base-((baseProducer+4)&~3))>>2));
        f.h(index,0x2000|(r<<8)|encodedIndex);
        f.h(load,(variant==="byte"?0x5c00:0x5800)|(r<<6)|(b<<3)|d);
        f.h(xfer,0x4700|(d<<3));body.push(xfer);
        f.thumbB(target,target);f.thumbB(decoy,decoy);
    }else{
        const b=variant==="pc-base"?15:subtract?6:0,r=subtract?5:1,cond=subtract?1:14;
        f.armB(p,variant==="overlap"?pool:variant==="unknown-base"?index:variant==="unknown-index"?load:target,1);
        f.w(baseProducer,variant==="pc-base"?0xe1a00000:variant==="alias"?0xe3a0040a|(b<<12):
            0xe28f0000|(b<<12)|(base-baseProducer-8));
        f.w(index,0xe3a00000|(r<<12)|encodedIndex);
        f.w(load,(cond<<28)|(variant==="post-index"?0x0610f000:0x0710f000)|(subtract?0:0x00800000)|(b<<16)|((variant==="rrx"?0:shift)<<7)|
            (variant==="pc-index"?15:r)|(variant==="writeback"?0x00200000:0)|
            (variant==="shift-register"?0x10:variant==="rrx"?0x60:0)|
            (variant==="byte"?0x00400000:0));
        // Put a real unaligned base in Rn; a scaled index alone cannot do it.
        if(variant==="unaligned")f.w(baseProducer,0xe28f0000|(b<<12)|(base-baseProducer-8+1));
        f.armB(target,target);f.armB(decoy,decoy);f.armB(resume,resume);
    }
    const value=target|(t?1:3);
    f.w(pool,variant==="overlap"?0xeafffffe:value);f.w(witness,tag(decoy));
    const blocks=[...(t?[f.blocks[0]]:[]),f.row(p,t,body),f.row(target,t,[target]),f.row(decoy,t,[decoy])];
    if(!t)blocks.push(f.row(resume,false,[resume]));
    if(variant==="overlap")blocks.push(f.row(pool,false,[pool]));
    return {...f,blocks,load:tag(load),xfer:tag(xfer),target:tag(target),decoy:tag(decoy),resume,pool,value};
}
const indexedTableLayouts=[[0x20,false],[0x400,false],[0xc0,false,"pc-base"],[0x60,true],[0x420,true]];
for(const [offset,t,variant] of indexedTableLayouts){
    const f=indexedTableFixture(offset,t,variant),before=analyze(f.rom,f.root,f.blocks),
        after=analyze(f.rom,f.root,f.blocks,{sparseInventory:true,derivedWordLoads:true});
    assert(!before.indirectExamples.some(e=>e.from===f.xfer));
    assert(after.derivedWordReadExamples.some(e=>e.key===f.load&&e.address===f.pool&&e.value===f.value));
    const edge=after.indirectExamples.find(e=>e.from===f.xfer);
    assert.equal(edge?.key,f.target);assert(!rooted(after,f.decoy));assert.equal(after.admission,false);
    if(!t)assert.equal(edge.mechanism,"ldr-pc");
    if(!t&&offset>0x300)assert(rooted(after,f.resume),"predicated LDR PC bypass missing");
}
for(const [t,variant,reason] of [
    [false,"unknown-base","unknown-derived-word-base"],[false,"unknown-index","unknown-derived-word-base"],
    [false,"unaligned","unaligned-derived-word"],[false,"alias","noncanonical-derived-word"],
    [false,"byte","unsupported-rooted-transfer"],[false,"writeback","unsupported-rooted-transfer"],
    [false,"post-index","unsupported-rooted-transfer"],
    [false,"shift-register","unsupported-rooted-transfer"],[false,"rrx","unsupported-rooted-transfer"],
    [false,"pc-index","unsupported-rooted-transfer"],
    [true,"unknown-base","unknown-derived-word-base"],[true,"unknown-index","unknown-derived-word-base"],
    [true,"unaligned","unaligned-derived-word"],
]){
    const f=indexedTableFixture(0x80,t,variant),
        r=analyze(f.rom,f.root,f.blocks,{derivedWordLoads:true,sparseInventory:true});
    assert(unresolved(r,f.load,reason),JSON.stringify({t,variant,r}));
    // The unknown paths have a valid sibling. An unresolved result even
    // after a successful sibling proves it did not borrow that witness.
    if(!variant.startsWith("unknown-"))assert(!r.indirectExamples.some(e=>e.from===f.xfer));
    assert(!rooted(r,f.decoy));assert.equal(r.admission,false);
}
// A Thumb LDRB can recover the original unsigned byte, but replacing a
// word pointer load with it must not authenticate the full ROM address.
// The numeric branch attempt is informative; no such block is admitted.
for(const offset of [0x80,0x420]){
    const f=indexedTableFixture(offset,true,"byte"),operand=f.value&255,
        r=analyze(f.rom,f.root,f.blocks,{derivedWordLoads:true,sparseInventory:true});
    assert.deepEqual(r.derivedScalarReadExamples.filter(x=>x.key===f.load),
        [{key:f.load,address:f.pool,width:1,signed:false,value:operand}]);
    assert.equal(r.derivedWordReadExamples.filter(x=>x.key===f.load).length,0);
    assert.deepEqual(r.indirectExamples.filter(x=>x.from===f.xfer).map(x=>x.key),[operand]);
    assert(operand!==f.target&&unresolved(r,operand,"missing-decoded-entry"));
    assert(!rooted(r,operand)&&!rooted(r,f.decoy));
    assert.equal(r.linkedReturnEdges,0);assert.equal(r.admission,false);
}
{
    const f=indexedTableFixture(0x40,false,"overlap"),
        r=analyze(f.rom,f.root,f.blocks,{derivedWordLoads:true,sparseInventory:true});
    assert.equal(r.reason,"rooted-code-literal-overlap");assert.equal(r.admission,false);
}
const tableLayouts=[[0x80,"arm-positive"],[0x440,"arm-negative"],[0x40,"thumb"],[0x380,"thumb"]];
for(const [offset,kind] of tableLayouts){
    const f=tableFixture(offset,kind);
    const baseline=analyze(f.rom,f.root,f.blocks);
    assert(!baseline.indirectExamples.some(e=>e.from===f.xfer));
    assert.equal(baseline.derivedWordReads,undefined);
    const r=analyze(f.rom,f.root,f.blocks,{derivedWordLoads:true});
    assert(r.derivedWordReadExamples.some(e=>e.key===f.load&&e.address===f.pool&&e.value===f.value),JSON.stringify(r));
    const edge=r.indirectExamples.find(e=>e.from===f.xfer&&e.key===f.target);
    assert(edge);if(kind!=="thumb")assert.equal(edge.mechanism,"ldr-pc");
    assert.equal(r.status,"closed-within-model",JSON.stringify(r));assert.equal(r.admission,false);
}
for(const [kind,variant,reason] of [
    ["arm-positive","unknown","unknown-derived-word-base"],
    ["arm-positive","unaligned","unaligned-derived-word"],
    ["arm-positive","alias","noncanonical-derived-word"],
    ["arm-negative","writeback","unsupported-rooted-transfer"],
    ["arm-positive","store-writeback","unsupported-rooted-transfer"],
    ["thumb","unknown","unknown-derived-word-base"],
    ["thumb","join","unknown-derived-word-base"],
    ["arm-positive","overlap","rooted-code-literal-overlap"]
]){
    const f=tableFixture(0x100,kind,variant),r=analyze(f.rom,f.root,f.blocks,{derivedWordLoads:true});
    assert(r.reason===reason||r.unresolvedExamples.some(e=>e.reason===reason),JSON.stringify(r));
    assert.equal(r.status,"indeterminate");assert.equal(r.admission,false);
    assert.equal(r.indirectExamples.some(e=>e.from===f.xfer&&e.key===f.target),variant==="join",variant);
}
{
    const f=tableFixture(0x80,"arm-negative","conditional"),r=analyze(f.rom,f.root,f.blocks,{derivedWordLoads:true});
    assert(rooted(r,f.resume)&&r.indirectExamples.some(e=>e.from===f.xfer&&e.key===f.target));
}
// Startup mode writes can switch exposed R8-R14; the diagnostic
// never inherits a banked address from before the write.
function psrFixture(offset,form,variant="known"){
    const f=fixture(offset),p=f.root,to=p+0x44,producer=p+4,init=p+8,psr=p+12,xfer=p+16;
    const reg=variant==="banked"||variant==="conditional"||variant==="flags-banked"?9:3;
    f.armB(p,to,1);
    f.w(producer,0xe28f0000|(reg<<12)|(to-producer-8));
    f.w(init,variant==="unknown"?0xe1a00000:0xe3a060df);
    const cond=variant==="conditional"?0x10000000:0xe0000000;
    const fields=variant==="flags-banked"?8:variant==="fields"?3:form==="register"?9:1;
    const src=form==="register"?0x0120f006:0x0320f000|(variant==="invalid"?0x00:0xd3);
    f.w(psr,cond|src|(fields<<16)|(variant==="spsr"?0x00400000:0));
    f.w(xfer,0xe12fff10|reg);
    f.armB(to,to);
    return {...f,psr,xfer,to,reg,blocks:[f.row(p,false,[p,producer,init,psr,xfer]),f.row(to,false,[to])]};
}
const psrLayouts=[[0x120,"register"],[0x680,"immediate"]];
for(const [offset,form] of psrLayouts){
    for(const [variant,expected,reason] of [
        ["known",true,null],
        ["banked",false,"unsupported-rooted-transfer"],
        ["conditional",true,"unsupported-rooted-transfer"],
        ["flags-banked",true,null],
        ["fields",false,"unsupported-rooted-psr-fields"],
        ["spsr",false,"unsupported-rooted-transfer"],
        ...(form==="register"?[["unknown",false,"unknown-rooted-psr-control"]]:
            [["invalid",false,"invalid-rooted-psr-mode"]])
    ]){
        const f=psrFixture(offset,form,variant),r=analyze(f.rom,f.root,f.blocks,{derivedWordLoads:true});
        assert.equal(r.indirectExamples.some(x=>x.from===f.xfer&&x.key===f.to),expected);
        assert.equal(r.status,reason?"indeterminate":"closed-within-model",JSON.stringify(r));
        if(reason)assert(unresolved(r,variant==="banked"||variant==="conditional"?f.xfer:f.psr,reason));
        assert.equal(r.admission,false);
    }
}
// Independent layouts demonstrate ascending register/address association even
// in decrement forms; a stale pre-load register must not survive a RAM load.
function ldmFixture(offset,mode,variant="known"){
    const f=fixture(offset),p=f.root,target=p+0x40,other=p+0x54,table=p+0xa0;
    const checkWb=variant==="check-writeback",pr=p+4,init=p+8,load=p+12,
        compare=load+(checkWb?8:4),xfer=compare+4;
    const up=mode[0]==="i",pre=mode[1]==="b",wb=pre||checkWb||variant==="base-in-list";
    const [rn,lo,hi]=up?[4,1,7]:[6,2,9];
    const base=table+(up?(pre?-4:0):pre?8:4)+(variant==="unaligned"?1:0);
    const mask=(1<<lo)|(1<<hi);
    f.armB(p,target,1); // Independently give stock CFG the terminal case.
    f.w(pr,variant==="unknown"?0xe1a00000:variant==="ram"?0xe3a00402|(rn<<12):
        0xe28f0000|(rn<<12)|(base-pr-8));
    f.w(init,0xe28f0000|(hi<<12)|(other-init-8));
    f.w(load,((variant==="predicated"?1:14)<<28)|0x08100000|(pre?0x01000000:0)|
        (up?0x00800000:0)|(wb?0x00200000:0)|(rn<<16)|
        (variant==="empty"?0:mask|(variant==="pc"?0x8000:0)|(variant==="base-in-list"?1<<rn:0))|
        (variant==="user-bank"?0x00400000:0));
    if(checkWb){
        f.w(load+4,0xe590000c|(rn<<16)|(hi<<12));
        f.w(base+(up?8:-8)+12,target);
    }
    const compareGroup={ia:0xe3500000,ib:0xe3100000,da:0xe3300000,db:0xe3700000};
    f.w(compare,compareGroup[mode]|(hi<<16)|(variant==="compare-rd"?0x1000:0));
    f.w(xfer,0xe12fff10|hi);
    f.armB(target,target);f.armB(other,other);
    f.w(table,0x14563289);f.w(table+4,target);
    return {...f,load,compare,xfer,target,other,table,hi,blocks:[f.row(p,false,[p,pr,init,load,...(checkWb?[load+4]:[]),compare,xfer]),
        f.row(target,false,[target]),f.row(other,false,[other])]};
}
const ldmLayouts=[[0x180,"ia"],[0x580,"db"]];
for(const [offset,mode] of [...ldmLayouts,[0x280,"ib"],[0x480,"da"]]){
    const f=ldmFixture(offset,mode),r=analyze(f.rom,f.root,f.blocks,{derivedWordLoads:true});
    assert.deepEqual(r.derivedWordReadExamples.filter(x=>x.key===f.load),[
        {key:f.load,address:f.table,value:0x14563289},{key:f.load,address:f.table+4,value:f.target}]);
    assert(r.indirectExamples.some(x=>x.from===f.xfer&&x.key===f.target&&x.register===f.hi));
    assert.equal(r.status,"closed-within-model",JSON.stringify(r));
    assert.equal(r.admission,false);
}
for(const mode of ["ia","ib","da","db"]){
    const f=ldmFixture(0x180,mode,"check-writeback"),r=analyze(f.rom,f.root,f.blocks,{derivedWordLoads:true});
    assert.equal(r.derivedWordReads,3,JSON.stringify(r));
    assert(r.indirectExamples.some(x=>x.from===f.xfer&&x.key===f.target),JSON.stringify(r));
    assert.equal(r.status,"closed-within-model");
}
{
    const f=ldmFixture(0x540,"db","compare-rd"),r=analyze(f.rom,f.root,f.blocks,{derivedWordLoads:true});
    assert(!rooted(r,f.xfer));
    assert(unresolved(r,f.compare,"unsupported-rooted-transfer"));
}
for(const variant of ["unknown","ram","unaligned","empty","pc","base-in-list","user-bank","predicated"]){
    const f=ldmFixture(0x540,"db",variant),r=analyze(f.rom,f.root,f.blocks,{derivedWordLoads:true}),
        targets=r.indirectExamples.filter(x=>x.from===f.xfer).map(x=>x.key).sort((a,b)=>a-b);
    if(variant==="predicated"){
        assert.deepEqual(targets,[f.target,f.other]); // predicate false retains old facts
    }else{
        assert.deepEqual(targets,[]);
        assert.equal(r.derivedWordReads,0);
        assert.equal(r.status,"indeterminate",variant);
        assert(r.unresolvedExamples.some(x=>x.key===f.load&&x.reason.includes("block-load")));
    }
    assert.equal(r.admission,false);
}
// Two separately laid-out Thumb block reads: normal writeback can point
// at the next word; base-in-list must retain the loaded value instead.
function thumbLdmFixture(offset,baseInList,variant="known"){
    const f=fixture(offset),p=f.thumb,producer=p+2,load=p+4,xfer=p+8,to=p+0x58,
        table=p+0xa0,rn=baseInList?2:5,lo=baseInList?rn:1,hi=baseInList?6:7;
    f.thumbBCC(p,variant==="join"?load:to);
    const source=table+Number(variant==="unaligned");
    f.h(producer,variant==="unknown"?0x46c0:variant==="unaligned"?0x4800|(rn<<8)|((p+0x90-((producer+4)&~3))>>2):
        0xa000|(rn<<8)|((source-((producer+4)&~3))>>2));
    if(variant==="unaligned")f.w(p+0x90,BOOT+(source-BOOT));
    f.h(load,0xc800|(rn<<8)|(variant==="empty"?0:(1<<lo)|(1<<hi)));
    f.h(load+2,0x6800|(rn<<3)|hi); // LDR hi,[rn,#0] distinguishes the two effects.
    f.h(xfer,0x4700|(hi<<3));f.thumbB(to,to);
    f.w(table,baseInList?table+8:0x12345678);f.w(table+4,0xffffffff);f.w(table+8,to|1);
    const blocks=[f.blocks[0],f.row(p,true,[p,producer,load,load+2,xfer]),f.row(to,true,[to])];
    return {...f,blocks,load:load|1,xfer:xfer|1,target:to|1,table};
}
const thumbLdmLayouts=[[0x100,false],[0x460,true]];
for(const [offset,inside] of thumbLdmLayouts){
    const f=thumbLdmFixture(offset,inside),r=analyze(f.rom,f.root,f.blocks,{derivedWordLoads:true});
    assert.equal(r.derivedWordReads,3,JSON.stringify(r));
    assert(r.indirectExamples.some(x=>x.from===f.xfer&&x.key===f.target));
    assert.equal(r.status,"closed-within-model");assert.equal(r.admission,false);
}
for(const [variant,reason] of [["unknown","unknown-rooted-block-load-base"],["join","unknown-rooted-block-load-base"],
    ["unaligned","unaligned-rooted-block-load"],["empty","unsupported-rooted-block-load-form"]]){
    const f=thumbLdmFixture(0x3a0,true,variant),r=analyze(f.rom,f.root,f.blocks,{derivedWordLoads:true});
    assert(unresolved(r,f.load,reason),JSON.stringify(r));
    assert.equal(r.indirectExamples.some(x=>x.from===f.xfer&&x.key===f.target),variant==="join");
    assert.equal(r.status,"indeterminate");assert.equal(r.admission,false);
}
// An ordinary Thumb STMIA keeps unrelated register facts, and its
// writeback is arithmetic, never a claim about values written to RAM.
{
    const f=fixture(0x520),p=f.thumb,pool=p+0x40,target=p+0x50;
    f.h(p,0x4a00|((pool-((p+4)&~3))>>2));f.w(pool,0x02000000);
    f.h(p+2,0xa500|((target-((p+6)&~3))>>2));
    f.h(p+4,0xc201); // STMIA r2!,{r0}, resident WRAM
    f.h(p+6,0x46af); // MOV pc,r5 preserves Thumb
    f.thumbB(target,target);
    const r=analyze(f.rom,f.root,[f.blocks[0],f.row(p,true,[p,p+2,p+4,p+6]),f.row(target,true,[target])],
        {derivedWordLoads:true});
    assert(r.indirectExamples.some(x=>x.from===(p+7)&&x.key===(target|1)));
    assert.equal(r.derivedWordReads,0);
    assert.equal(r.status,"closed-within-model");
}
// The full inventory reaches the old 32K-site ceiling before graph
// traversal, even though two relocated roots each need four sites.
function withUnrelatedSites(f,thumb){
    const width=thumb?2:4,base=thumb?0x18000:0x4000;
    const rom=Buffer.alloc(base+8400*8*width);f.rom.copy(rom);
    const extra=[];
    for(let i=0;i<4200;i++){
        const off=base+i*8*width,addr=BOOT+off,body=[];
        for(let j=0;j<8;j++){
            const p=off+j*width;body.push(BOOT+p);
            if(thumb)rom.writeUInt16LE(0x46c0,p);
            else rom.writeUInt32LE(0xe1a00000,p);
        }
        extra.push(f.row(addr,thumb,body));
    }
    return {...f,rom,blocks:[...extra,...f.blocks]};
}
for(const [off,thumb] of [[0,false],[0x440,true]]){
    const f=fixture(off,{branch:"unconditional",negativePool:thumb}),n=withUnrelatedSites(f,thumb);
    const full=analyze(n.rom,f.root,n.blocks),small=analyze(f.rom,f.root,f.blocks),
        sparse=analyze(n.rom,f.root,n.blocks,{sparseInventory:true});
    assert.equal(full.reason,"inventory-budget");
    assert.equal(full.rootedSites,0);
    assert.equal(sparse.status,small.status);
    assert.equal(sparse.inventoryMode,"root-demand");
    assert(sparse.indexedBlocks>=4200);
    assert(sparse.inspectedBlocks<10);
    assert(sparse.decodedSites<20);
    assert.deepEqual(sparse.rootedExamples,small.rootedExamples);
    assert.deepEqual(sparse.unresolvedExamples,small.unresolvedExamples);
    const open=withUnrelatedSites(fixture(off,{branch:"suffix"}),thumb);
    const rejected=analyze(open.rom,open.root,open.blocks,{sparseInventory:true});
    assert(unresolved(rejected,(open.thumb+4)|1,"missing-decoded-entry"));
}
{
    const f=tableFixture(0x100,"arm-positive","overlap"),n=withUnrelatedSites(f,true),
        r=analyze(n.rom,n.root,n.blocks,{sparseInventory:true,derivedWordLoads:true});
    assert.equal(r.reason,"rooted-code-literal-overlap");
    assert.equal(r.admission,false);
}
{
    // With many potential spans that really cover the root, the relevant
    // inspection still fails closed instead of discarding alternative owners.
    const f=fixture(0),body=Array.from({length:8},(_,j)=>f.root+4*j);
    const r=analyze(f.rom,f.root,Array.from({length:4200},()=>f.row(f.root,false,body)),
        {sparseInventory:true});
    assert.equal(r.reason,"inventory-budget");assert.equal(r.admission,false);
}
const root=fs.mkdtempSync(path.join(os.tmpdir(),"rooted-rom-cfg-"));
try{
    for(const offset of [0,0x440]){
        const profile=path.join(root,"empty.json");
        fs.writeFileSync(profile,JSON.stringify({seeds:[],relocations:[]}));
        const f=fixture(offset),rom=path.join(root,"case"+offset+".gba"),dir=path.join(root,"java"+offset),
            audit=path.join(root,"audit"+offset+".json");
        fs.writeFileSync(rom,f.rom);
        const run=(dest,report,...flags)=>spawnSync(process.execPath,[path.join(__dirname,"..","recompiler.js"),rom,"96",
            "--java-dir",dest,"--no-cartridge","--profile",profile,"--audit",report,...flags],{encoding:"utf8"});
        const result=run(dir,audit,"--audit-rooted-rom-cfg");
        assert.equal(result.status,0,result.stderr);
        const r=JSON.parse(fs.readFileSync(audit,"utf8")).codeDiscovery.rootedRomCfg;
        assert(rooted(r,f.root)&&rooted(r,f.bx)&&rooted(r,f.thumb|1));
        assert(!rooted(r,f.data|1));assert.equal(r.admission,false);
        assert.equal(r.returnCandidates,1);
        assert(unresolved(r,f.resume|1,"unproved-call-continuation"));
        const plain=dir+"-plain",plainAudit=audit+"-plain",base=run(plain,plainAudit);
        assert.equal(base.status,0,base.stderr);
        assert.equal(JSON.parse(fs.readFileSync(plainAudit,"utf8")).codeDiscovery.rootedRomCfg,undefined);
        assert.deepEqual(files(dir),files(plain));
        for(const file of files(dir))
            assert.deepEqual(fs.readFileSync(path.join(dir,file)),fs.readFileSync(path.join(plain,file)),file);
    }
    for(const [offset,inside] of thumbLdmLayouts){
        const f=thumbLdmFixture(offset,inside),stem=path.join(root,"thumb-ldm-"+offset),profile=path.join(root,"empty.json");
        fs.writeFileSync(stem+".gba",f.rom);
        const run=(suffix,...flags)=>{
            const directory=stem+suffix,report=directory+".json",p=spawnSync(process.execPath,
                [path.join(__dirname,"..","recompiler.js"),stem+".gba","96","--java-dir",directory,
                "--profile",profile,"--no-cartridge","--audit",report,"--audit-rooted-rom-cfg",...flags],{encoding:"utf8"});
            assert.equal(p.status,0,p.stderr);
            return [directory,JSON.parse(fs.readFileSync(report,"utf8")).codeDiscovery.rootedRomCfg];
        };
        const [base]=run("-base"),[derived,audit]=run("-derived","--audit-rooted-derived-loads","--audit-rooted-sparse-inventory");
        assert(audit.indirectExamples.some(x=>x.from===f.xfer&&x.key===f.target),JSON.stringify(audit));
        assert.deepEqual(files(base),files(derived));
        for(const file of files(base))assert.deepEqual(fs.readFileSync(path.join(base,file)),fs.readFileSync(path.join(derived,file)));
    }
    for(const [offset,mode] of ldmLayouts){
        const f=ldmFixture(offset,mode),stem=path.join(root,"ldm-"+offset),profile=path.join(root,"empty.json");
        fs.writeFileSync(stem+".gba",f.rom);
        const run=(suffix,...flags)=>{
            const dir=stem+suffix,report=dir+".json";
            const r=spawnSync(process.execPath,[path.join(__dirname,"..","recompiler.js"),stem+".gba","96",
                "--java-dir",dir,"--no-cartridge","--profile",profile,"--audit",report,"--audit-rooted-rom-cfg",...flags],
                {encoding:"utf8"});
            assert.equal(r.status,0,r.stderr);
            return [dir,JSON.parse(fs.readFileSync(report,"utf8")).codeDiscovery.rootedRomCfg];
        };
        const [base,before]=run("-base"),[test,after]=run("-derived","--audit-rooted-derived-loads","--audit-rooted-sparse-inventory");
        assert(!rooted(before,f.xfer));
        assert(after.indirectExamples.some(x=>x.from===f.xfer&&x.key===f.target),JSON.stringify(after));
        assert.deepEqual(files(base),files(test));
        for(const name of files(base))
            assert.deepEqual(fs.readFileSync(path.join(base,name)),fs.readFileSync(path.join(test,name)),name);
    }
    for(const [offset,form] of psrLayouts){
        const f=psrFixture(offset,form),stem=path.join(root,"psr-"+offset),profile=path.join(root,"empty.json");
        fs.writeFileSync(stem+".gba",f.rom);
        function run(suffix,...flags){
            const directory=stem+suffix,report=directory+".json";
            const r=spawnSync(process.execPath,[path.join(__dirname,"..","recompiler.js"),stem+".gba","96",
                "--java-dir",directory,"--no-cartridge","--profile",profile,"--audit",report,
                "--audit-rooted-rom-cfg",...flags],{encoding:"utf8"});
            assert.equal(r.status,0,r.stderr);
            return [directory,JSON.parse(fs.readFileSync(report,"utf8")).codeDiscovery.rootedRomCfg];
        }
        const [base,b0]=run("-original");
        const [test,b1]=run("-extended","--audit-rooted-derived-loads","--audit-rooted-sparse-inventory");
        assert(!rooted(b0,f.xfer));
        assert(b1.indirectExamples.some(x=>x.from===f.xfer&&x.key===f.to),JSON.stringify(b1));
        assert.deepEqual(files(base),files(test));
        for(const p of files(base))
            assert.deepEqual(fs.readFileSync(path.join(base,p)),fs.readFileSync(path.join(test,p)),p);
    }
    for(const [offset,t,variant] of indexedTableLayouts){
        const f=indexedTableFixture(offset,t,variant),stem=path.join(root,"indexed-"+offset),profile=path.join(root,"empty.json");
        fs.writeFileSync(stem+".gba",f.rom);
        const run=(suffix,...flags)=>{
            const dir=stem+suffix,report=dir+".json",result=spawnSync(process.execPath,
                [path.join(__dirname,"..","recompiler.js"),stem+".gba","96","--java-dir",dir,
                "--profile",profile,"--no-cartridge","--audit",report,"--audit-rooted-rom-cfg",...flags],
                {encoding:"utf8"});
            assert.equal(result.status,0,result.stderr);
            return [dir,JSON.parse(fs.readFileSync(report,"utf8")).codeDiscovery.rootedRomCfg];
        };
        const [base,before]=run("-base");
        const [test,after]=run("-derived","--audit-rooted-derived-loads","--audit-rooted-sparse-inventory");
        assert(!before.indirectExamples.some(e=>e.from===f.xfer));
        assert(after.derivedWordReadExamples.some(e=>e.key===f.load&&e.address===f.pool&&e.value===f.value));
        assert(after.indirectExamples.some(e=>e.from===f.xfer&&e.key===f.target),JSON.stringify(after));
        assert(!rooted(after,f.decoy));assert.equal(after.admission,false);
        assert.deepEqual(files(base),files(test));
        for(const name of files(base))
            assert.deepEqual(fs.readFileSync(path.join(base,name)),fs.readFileSync(path.join(test,name)),name);
    }
    for(const [offset,kind] of tableLayouts){
        const f=tableFixture(offset,kind),stem=path.join(root,"table-"+offset),profile=path.join(root,"empty.json");
        fs.writeFileSync(stem+".gba",f.rom);
        function run(suffix,...flags){
            const directory=stem+suffix,report=directory+".json";
            const r=spawnSync(process.execPath,[path.join(__dirname,"..","recompiler.js"),stem+".gba","96",
                "--java-dir",directory,"--no-cartridge","--profile",profile,"--audit",report,...flags],{encoding:"utf8"});
            assert.equal(r.status,0,r.stderr);
            return [directory,JSON.parse(fs.readFileSync(report,"utf8")).codeDiscovery.rootedRomCfg];
        }
        const [older,original]=run("-base","--audit-rooted-rom-cfg");
        const [newer,extended]=run("-derived","--audit-rooted-rom-cfg","--audit-rooted-derived-loads");
        const [sparseDir,sparse]=run("-sparse","--audit-rooted-rom-cfg","--audit-rooted-derived-loads",
            "--audit-rooted-sparse-inventory");
        assert.equal(original.derivedWordReads,undefined);
        assert.equal(sparse.inventoryMode,"root-demand");
        assert.deepEqual(sparse.derivedWordReadExamples,extended.derivedWordReadExamples);
        assert.deepEqual(sparse.indirectExamples,extended.indirectExamples);
        assert(extended.derivedWordReadExamples.some(e=>e.key===f.load&&e.address===f.pool),JSON.stringify(extended));
        assert(extended.indirectExamples.some(e=>e.from===f.xfer&&e.key===f.target),JSON.stringify(extended));
        for(const candidate of [newer,sparseDir]){
            assert.deepEqual(files(older),files(candidate));
            for(const file of files(older))
                assert.deepEqual(fs.readFileSync(path.join(older,file)),fs.readFileSync(path.join(candidate,file)),file);
        }
    }
    for(const [offset,t] of [[0x60,false],[0x490,true]]){
        const f=linkedFixture(offset,t),rom=path.join(root,"link-"+offset+".gba"),
            audit=path.join(root,"link-"+offset+".json"),out=path.join(root,"link-"+offset),
            profile=path.join(root,"empty.json");
        fs.writeFileSync(rom,f.rom);
        const run=(dir,report,...flags)=>spawnSync(process.execPath,[path.join(__dirname,"..","recompiler.js"),rom,"96",
            "--java-dir",dir,"--no-cartridge","--profile",profile,"--audit",report,...flags],{encoding:"utf8"});
        const audited=run(out,audit,"--audit-rooted-rom-cfg");
        assert.equal(audited.status,0,audited.stderr);
        const rr=JSON.parse(fs.readFileSync(audit,"utf8")).codeDiscovery.rootedRomCfg;
        assert.equal(rr.linkedReturnEdges,2,JSON.stringify(rr));
        const plain=run(out+"-plain",audit+"-plain");
        assert.equal(plain.status,0,plain.stderr);
        assert.deepEqual(files(out),files(out+"-plain"));
        for(const file of files(out))
            assert.deepEqual(fs.readFileSync(path.join(out,file)),fs.readFileSync(path.join(out+"-plain",file)),file);
    }
    for(const [offset,thumbCaller] of [[0,false],[0x440,true]]){
        const f=mixedLink(offset,thumbCaller),stem=path.join(root,"mixed-"+offset),rom=stem+".gba",
            profile=path.join(root,"empty.json");
        fs.writeFileSync(rom,f.rom);
        const run=(out,audit,...flags)=>spawnSync(process.execPath,[path.join(__dirname,"..","recompiler.js"),rom,"96",
            "--java-dir",out,"--no-cartridge","--profile",profile,"--audit",audit,...flags],{encoding:"utf8"});
        const audited=run(stem,stem+".json","--audit-rooted-rom-cfg");
        assert.equal(audited.status,0,audited.stderr);
        const cfg=JSON.parse(fs.readFileSync(stem+".json","utf8")).codeDiscovery.rootedRomCfg;
        assert(cfg.linkedReturnExamples.some(x=>x.call===f.call&&x.from===f.ret&&x.key===f.done),JSON.stringify(cfg));
        const plain=run(stem+"-plain",stem+"-plain.json");
        assert.equal(plain.status,0,plain.stderr);
        assert.deepEqual(files(stem),files(stem+"-plain"));
        for(const name of files(stem))
            assert.deepEqual(fs.readFileSync(path.join(stem,name)),fs.readFileSync(path.join(stem+"-plain",name)),name);
    }
    for(const [offset,mode] of [[0x80,"arm"],[0x500,"thumb"]]){
        const f=diamond(offset,mode,"unknown"),rom=path.join(root,"join-"+mode+".gba"),
            audit=path.join(root,"join-"+mode+".json");
        fs.writeFileSync(rom,f.rom);
        const run=spawnSync(process.execPath,[path.join(__dirname,"..","recompiler.js"),rom,"96",
            "--java-dir",path.join(root,"join-"+mode),"--no-cartridge","--profile",path.join(root,"empty.json"),
            "--audit",audit,"--audit-rooted-rom-cfg"],{encoding:"utf8"});
        assert.equal(run.status,0,run.stderr);
        const r=JSON.parse(fs.readFileSync(audit,"utf8")).codeDiscovery.rootedRomCfg;
        assert(r.indirectExamples.some(e=>e.from===f.join&&e.key===f.targetA),JSON.stringify(r));
        assert(unresolved(r,f.join,"unsupported-rooted-transfer"));
        assert(!r.indirectExamples.some(e=>e.from===f.join&&e.key===f.targetB));
        assert.equal(r.admission,false);
    }
    for(const [offset,t,phase] of [[0xc0,false,0],[0x440,true,0],[0x480,true,1]]){
        const f=movPc(offset,t,"known",phase),stem=path.join(root,"mov-pc-"+offset),
            rom=stem+".gba",profile=path.join(root,"empty.json");
        fs.writeFileSync(rom,f.rom);
        const run=(out,audit,...flags)=>spawnSync(process.execPath,[path.join(__dirname,"..","recompiler.js"),rom,"96",
            "--java-dir",out,"--no-cartridge","--profile",profile,"--audit",audit,...flags],{encoding:"utf8"});
        const audited=run(stem,stem+".json","--audit-rooted-rom-cfg");
        assert.equal(audited.status,0,audited.stderr);
        const cfg=JSON.parse(fs.readFileSync(stem+".json","utf8")).codeDiscovery.rootedRomCfg;
        assert(cfg.indirectExamples.some(x=>x.from===f.mov&&x.key===f.target&&x.operand===f.raw),JSON.stringify(cfg));
        const plain=run(stem+"-plain",stem+"-plain.json");
        assert.equal(plain.status,0,plain.stderr);
        assert.deepEqual(files(stem),files(stem+"-plain"));
        for(const name of files(stem))
            assert.deepEqual(fs.readFileSync(path.join(stem,name)),fs.readFileSync(path.join(stem+"-plain",name)),name);
    }
    for(const [offset,variant] of [[0x140,"always"],[0x540,"predicated"]]){
        const f=armPcRead(offset,variant),stem=path.join(root,"arm-pc-read-"+variant),rom=stem+".gba";
        fs.writeFileSync(rom,f.rom);
        const run=(out,audit,...flags)=>spawnSync(process.execPath,[path.join(__dirname,"..","recompiler.js"),rom,"96",
            "--java-dir",out,"--no-cartridge","--profile",path.join(root,"empty.json"),"--audit",audit,...flags],{encoding:"utf8"});
        const audited=run(stem,stem+".json","--audit-rooted-rom-cfg");
        assert.equal(audited.status,0,audited.stderr);
        const cfg=JSON.parse(fs.readFileSync(stem+".json","utf8")).codeDiscovery.rootedRomCfg;
        assert(cfg.indirectExamples.some(e=>e.from===f.xfer&&e.key===f.target&&e.register===3),JSON.stringify(cfg));
        assert.equal(unresolved(cfg,f.xfer,"unsupported-rooted-transfer"),variant==="predicated");
        assert.equal(cfg.admission,false);
        const plain=run(stem+"-plain",stem+"-plain.json");
        assert.equal(plain.status,0,plain.stderr);
        assert.deepEqual(files(stem),files(stem+"-plain"));
        for(const name of files(stem))
            assert.deepEqual(fs.readFileSync(path.join(stem,name)),fs.readFileSync(path.join(stem+"-plain",name)),name);
    }
    for(const offset of [0,0x440]){
        const f=armPredLiteral(offset),stem=path.join(root,"arm-pred-literal-"+offset),rom=stem+".gba";
        fs.writeFileSync(rom,f.rom);
        const run=(out,audit,...flags)=>spawnSync(process.execPath,[path.join(__dirname,"..","recompiler.js"),rom,"96",
            "--java-dir",out,"--no-cartridge","--profile",path.join(root,"empty.json"),"--audit",audit,...flags],{encoding:"utf8"});
        const audited=run(stem,stem+".json","--audit-rooted-rom-cfg"),plain=run(stem+"-plain",stem+"-plain.json");
        assert.equal(audited.status,0,audited.stderr);assert.equal(plain.status,0,plain.stderr);
        const cfg=JSON.parse(fs.readFileSync(stem+".json","utf8")).codeDiscovery.rootedRomCfg;
        assert.deepEqual(cfg.indirectExamples.filter(e=>e.from===f.xfer).map(e=>e.key).sort(),
            [f.bypass,f.target],JSON.stringify(cfg));
        assert.equal(cfg.admission,false);
        assert.deepEqual(files(stem),files(stem+"-plain"));
        for(const name of files(stem))
            assert.deepEqual(fs.readFileSync(path.join(stem,name)),fs.readFileSync(path.join(stem+"-plain",name)),name);
    }
    for(const [offset,kind] of adrLayouts){
        const f=adrFixture(offset,kind),stem=path.join(root,"adr-"+kind),rom=stem+".gba";
        fs.writeFileSync(rom,f.rom);
        const run=(out,audit,...flags)=>spawnSync(process.execPath,[path.join(__dirname,"..","recompiler.js"),rom,"96",
            "--java-dir",out,"--no-cartridge","--profile",path.join(root,"empty.json"),"--audit",audit,...flags],{encoding:"utf8"});
        const audited=run(stem,stem+".json","--audit-rooted-rom-cfg");
        assert.equal(audited.status,0,audited.stderr);
        const cfg=JSON.parse(fs.readFileSync(stem+".json","utf8")).codeDiscovery.rootedRomCfg;
        assert(cfg.indirectExamples.some(e=>e.from===f.xfer&&e.key===f.target),JSON.stringify(cfg));
        assert.equal(cfg.admission,false);
        const plain=run(stem+"-plain",stem+"-plain.json");
        assert.equal(plain.status,0,plain.stderr);
        assert.deepEqual(files(stem),files(stem+"-plain"));
        for(const name of files(stem))
            assert.deepEqual(fs.readFileSync(path.join(stem,name)),fs.readFileSync(path.join(stem+"-plain",name)),name);
    }
    for(const [offset,phase] of [[0,0],[0x500,2]]){
        const f=fixture(offset),q=BOOT+offset+0x280,other=q+0x20;
        // ARM MOV immediate at q contains Thumb NOP and Thumb B halfwords.
        // A conditional split genuinely reaches both modes, including a
        // Thumb target inside the upper halfword of the original ARM word.
        const thumbTarget=q+phase,loop=q+2+4+0x3a0*2;
        f.armB(f.root,q,1);
        f.w(f.root+4,0xe59f3014);f.w(f.root+8,0xe12fff13);
        f.w(f.root+0x20,thumbTarget|1);
        f.w(q,0xe3a046c0);f.armB(q+4,q+4);
        f.thumbB(loop,loop);f.thumbB(other,other);
        const blocks=[f.row(f.root,false,[f.root,f.root+4,f.root+8]),
            f.row(q,false,[q,q+4]),f.row(q,true,[q,q+2]),
            f.row(loop,true,[loop]),f.row(other,true,[other])];
        const r=analyze(f.rom,f.root,blocks);
        const noisy=withUnrelatedSites({...f,blocks},phase!==0);
        const sparse=analyze(noisy.rom,noisy.root,noisy.blocks,{sparseInventory:true});
        assert.equal(sparse.reason,r.reason);
        assert.deepEqual(sparse.rootedExamples,r.rootedExamples);
        assert.deepEqual(sparse.crossModeOverlapExamples,r.crossModeOverlapExamples);
        assert.equal(r.reason,"rooted-cross-mode-overlap",JSON.stringify(r));
        assert.equal(r.status,"indeterminate");
        assert.equal(r.admission,false);
        assert.equal(r.crossModeOverlapPairs,phase?1:2);
        assert.deepEqual(r.crossModeOverlapExamples.find(x=>x.thumbKey===(thumbTarget|1)),
            {armKey:q,thumbKey:thumbTarget|1,start:thumbTarget,bytes:2});
        const stem=path.join(root,"cross-mode-"+phase),rom=stem+".gba";
        fs.writeFileSync(rom,f.rom);
        const run=(dir,audit,...flags)=>spawnSync(process.execPath,[path.join(__dirname,"..","recompiler.js"),rom,"96",
            "--java-dir",dir,"--no-cartridge","--profile",path.join(root,"empty.json"),
            "--audit",audit,...flags],{encoding:"utf8"});
        const audited=run(stem,stem+".json","--audit-rooted-rom-cfg"),plain=run(stem+"-plain",stem+"-plain.json");
        assert.equal(audited.status,0,audited.stderr);assert.equal(plain.status,0,plain.stderr);
        const cfg=JSON.parse(fs.readFileSync(stem+".json","utf8")).codeDiscovery.rootedRomCfg;
        assert.equal(cfg.crossModeOverlapPairs,phase?1:2,JSON.stringify(cfg));
        assert.deepEqual(files(stem),files(stem+"-plain"));
        for(const name of files(stem))
            assert.deepEqual(fs.readFileSync(path.join(stem,name)),fs.readFileSync(path.join(stem+"-plain",name)),name);
        // The same decoded Thumb bytes, no genuine edge to them.
        f.w(f.root+0x20,other|1);
        const reject=analyze(f.rom,f.root,blocks);
        assert.equal(reject.status,"closed-within-model",JSON.stringify(reject));
        assert.equal(reject.crossModeOverlapPairs,0);
    }
}finally{fs.rmSync(root,{recursive:true,force:true});}
console.log("Rooted ROM CFG: 2 relocations, 57 stock CLI audits, interior edges, open call hypotheses, ARM/Thumb register joins, caller-bound BL/BX LR and copied-link mixed-mode returns, mode-preserving MOV PC, ARM MOV from PC, predicated ARM literal joins, ARM/Thumb ADR arithmetic and derived word-load holdouts, CPSR startup banking, flags-only compares, ARM/Thumb indexed word tables, and ARM/Thumb LDM word lanes, bounded sparse inventory plus cross-mode byte overlap/unsupported/missing/alias/suffix controls");
