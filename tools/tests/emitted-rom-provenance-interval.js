"use strict";
const assert=require("node:assert/strict"),{inspect,inspectTypedClaims}=require("../emitted-rom-provenance-interval");
const ROM=0x08000000;
function fixture(reloc,reach){
    const rom=Buffer.alloc(0xc00),a=x=>ROM+reloc+x,
        h=(p,v)=>rom.writeUInt16LE(v,p-ROM),w=(p,v)=>rom.writeUInt32LE(v>>>0,p-ROM),
        root=a(0xc0),veneer=a(0x180),entry=a(0x220),normal=a(0x222),candidate=a(0x280),
        pool=a(0x194),blocks=[],edges=[];
    const armB=(p,to)=>w(p,0xea000000|((to-p-8)>>2&0xffffff));
    const thumbB=(p,to)=>h(p,0xe000|((to-p-4)>>1&0x7ff));
    const block=(pc,thumb,widths,seed)=>{
        let next=pc;
        blocks.push({key:pc|Number(thumb),provenance:"emitted-decoder-sites",seed,
            sites:widths.map(width=>{const at=next;next+=width;return {pc:at,width};})});
    };
    const edge=(from,to,site,kind)=>edges.push({from,to,site,kind,provenance:"authenticated-native-edge"});
    armB(ROM,root);w(root,0xe3a00000);armB(root+4,veneer);
    block(root,false,[4,4]);edge(root,veneer,root+4,"encoded");
    w(veneer,0xe59f3000|(pool-veneer-8));w(veneer+4,0xe12fff13);w(pool,entry|1);
    block(veneer,false,[4,4]);edge(veneer,entry|1,veneer+4,"literal-bx");
    if(reach==="neither"){
        thumbB(entry,normal);edge(entry|1,normal|1,entry,"encoded");
    }else{
        const target=candidate+(reach==="interior"?2:0);
        h(entry,0xd000|((target-entry-4)>>1&255));edge(entry|1,target|1,entry,"encoded");
        edge(entry|1,normal|1,entry,"fallthrough");
    }
    block(entry,true,[2]);thumbB(normal,normal);block(normal,true,[2]);
    edge(normal|1,normal|1,normal,"encoded");
    h(candidate,0x2001);thumbB(candidate+2,candidate+2);
    block(candidate,true,[2,2],"pointer-scan");
    block(candidate+2,true,[2],"pointer-scan-child");
    edge(candidate|1,(candidate+2)|1,candidate+2,"encoded");
    edge((candidate+2)|1,(candidate+2)|1,candidate+2,"encoded");
    return {rom,root,entry,candidate,veneer,pool,opts:{blocks,edges,roots:[{key:root,provenance:"authenticated-rom-header"}],
        start:candidate+1,bytes:3}};
}

for(const reloc of [0,0x400]){
    const unrelated=fixture(reloc,"neither"),r=inspect(unrelated.rom,unrelated.opts);
    assert.equal(r.status,"only-unrooted-overlap");
    assert.equal(r.proven.length,0);assert.equal(r.speculative.length,3);
    assert.equal(r.refuse,true); // diagnostic classification is not admission

    const rooted=fixture(reloc,"at-start"),s=inspect(rooted.rom,rooted.opts);
    assert.equal(s.status,"trusted-overlap");
    assert.deepEqual(s.proven.map(x=>x.pc),[rooted.candidate,rooted.candidate+2,rooted.candidate+2]);
    assert.equal(s.speculative.length,0);

    const interior=fixture(reloc,"interior"),t=inspect(interior.rom,interior.opts);
    assert.equal(t.status,"trusted-overlap");
    assert.deepEqual(t.proven.map(x=>x.pc),[interior.candidate+2]);
    assert(t.speculative.some(x=>x.pc===interior.candidate));
    const {rom,opts,entry}=interior;
    assert.equal(inspect(rom,{...opts,roots:[{key:opts.roots[0].key,provenance:"pointer-scan"}]}).status,"indeterminate");
    // Contiguous printed sites do not establish straight-line execution
    // past an interior transfer. Preserve the exact entry but not its tail.
    const badArm=Buffer.from(rom),root=interior.root;
    badArm.writeUInt32LE((0xea000000|((interior.veneer-root-8)>>2&0xffffff))>>>0,root-ROM);
    const armTail=inspect(badArm,{...opts,start:root+4,bytes:4});
    assert.equal(armTail.status,"indeterminate");
    assert.equal(armTail.proven.length,0);
    assert.deepEqual(armTail.speculative.map(s=>s.pc),[root+4]);
    assert.equal(armTail.unknown[0].reason,"unsupported-rooted-transfer");
    assert.equal(inspect(badArm,{...opts,start:root,bytes:4}).status,"trusted-overlap");

    const badThumb=Buffer.from(rooted.rom),candidate=rooted.candidate;
    badThumb.writeUInt16LE(0xe000|(((rooted.entry+2-candidate-4)>>1)&0x7ff),candidate-ROM);
    const thumbTail=inspect(badThumb,{...rooted.opts,start:candidate+2,bytes:2});
    assert.equal(thumbTail.status,"indeterminate");
    assert.equal(thumbTail.proven.length,0);
    assert(thumbTail.speculative.every(s=>s.pc===candidate+2));
    assert.equal(inspect(badThumb,{...rooted.opts,start:candidate,bytes:2}).status,"trusted-overlap");

    const stale=opts.edges.map(e=>e.from===(entry|1)&&e.kind==="encoded"?{...e,to:e.to-2}:e);
    assert.equal(inspect(rom,{...opts,edges:stale}).reason,"native-edge-mismatch");
    assert.equal(inspect(rom,{...opts,edges:[...opts.edges,opts.edges[0]]}).reason,"ambiguous-edge");
    const missing=opts.edges.filter(e=>e.from!==(entry|1)||e.kind!=="encoded");
    assert.equal(inspect(rom,{...opts,edges:missing}).status,"indeterminate");
    const opaque=Buffer.from(rom);
    opaque.writeUInt16LE(0x4770,entry-ROM);
    assert.equal(inspect(opaque,opts).status,"indeterminate");
    const poolAlias=Buffer.from(rom);poolAlias.writeUInt32LE((entry|1)+2,interior.pool-ROM);
    assert.equal(inspect(poolAlias,opts).reason,"native-edge-mismatch");
}
for(const reloc of [0,0x400]){
    const f=fixture(reloc,"interior"),c=f.candidate;
    const claims=[
        {id:"bank",owner:"video-loader",type:"tiles",start:c,bytes:8},
        {id:"different-owner",owner:"audio-loader",type:"pcm",start:c+3,bytes:2},
        {id:"different-type",owner:"video-loader",type:"palette",start:c+6,bytes:2},
        {id:"duplicate-span",owner:"video-loader",type:"tiles",start:c+5,bytes:1},
        {id:"adjacent",owner:"audio-loader",type:"pcm",start:c+8,bytes:4},
        {id:"literal-data",owner:"unknown",type:"bytes",start:f.pool+1,bytes:2}
    ];
    const opts={...f.opts,claims};
    const r=inspectTypedClaims(f.rom,opts);
    assert.equal(r.status,"closed-within-model");
    assert.deepEqual(r.claims[0].declaredOverlaps,[
        {with:"different-owner",kind:"owner-conflict",start:c+3,bytes:2},
        {with:"different-type",kind:"type-conflict",start:c+6,bytes:2},
        {with:"duplicate-span",kind:"same-owner-type-overlap",start:c+5,bytes:1}
    ]);
    assert.equal(r.claims[0].codeStatus,"trusted-overlap");
    assert.equal(r.claims[0].rootedCodeSites,1);
    assert.equal(r.claims[0].unrootedCodeSites,2);
    assert.deepEqual(r.claims[4].declaredOverlaps,[]);
    assert.equal(r.claims[4].codeStatus,"no-emitted-overlap");
    assert.equal(r.admission,false);
    assert.equal(r.claims[5].rootedCodeSites,0);
    assert.deepEqual(r.claims[5].rootedBranchOperandExamples,[{loadSite:f.veneer,start:f.pool,bytes:4}]);
    const malformed=inspectTypedClaims(f.rom,{...opts,claims:[...claims,{...claims[0],start:c+50}]});
    assert.equal(malformed.reason,"claim-bounds-or-shape");
    const overflow=inspectTypedClaims(f.rom,{...opts,claims:[{...claims[0],bytes:Number.MAX_SAFE_INTEGER}]});
    assert.equal(overflow.reason,"claim-bounds-or-shape");
    const unverifiable=inspectTypedClaims(f.rom,{...opts,roots:[]});
    assert.equal(unverifiable.claims[0].rootedCodeSites,null);
    assert.equal(unverifiable.claims[0].declaredOverlaps.length,3);

    // A syntactically authentic continuation is not a proven return.
    // Replace the root's direct B by BL. Put the disputed resource on
    // the continuation, including a candidate correctly pointing there.
    const original=f.root+4,fall=original+4;
    const rom=Buffer.from(f.rom);
    rom.writeUInt32LE((0xeb000000|((f.veneer-original-8)>>2&0xffffff))>>>0,original-ROM);
    rom.writeUInt32LE(0xeafffffe,fall-ROM);
    const edge=(from,to,site,kind)=>({from,to,site,kind,provenance:"authenticated-native-edge"});
    const callOpts={...f.opts,blocks:[...opts.blocks,{key:fall,provenance:"emitted-decoder-sites",sites:[{pc:fall,width:4}]}],
        edges:[...opts.edges,edge(f.root,fall,original,"return-candidate"),edge(fall,fall,fall,"encoded")],
        claims:[{id:"return-body",owner:"test",type:"data",start:fall,bytes:4}]};
    const q=inspectTypedClaims(rom,callOpts);
    assert.equal(q.status,"indeterminate");
    assert.equal(q.claims[0].codeStatus,"indeterminate");
    assert.equal(q.claims[0].rootedCodeSites,0);
    assert.equal(q.claims[0].unrootedCodeSites,1);
    assert(q.openExamples.some(e=>e.reason==="unproved-call-continuation"&&e.target===fall));
    // Predicating that same BL provides an independently rooted bypass
    // only when the actual fallthrough edge has a native receipt.
    rom.writeUInt32LE((0x1b000000|((f.veneer-original-8)>>2&0xffffff))>>>0,original-ROM);
    assert.equal(inspectTypedClaims(rom,callOpts).claims[0].rootedCodeSites,0);
    const pred=inspectTypedClaims(rom,{...callOpts,edges:[...callOpts.edges,edge(f.root,fall,original,"fallthrough")]});
    assert.equal(pred.status,"closed-within-model");
    assert.equal(pred.claims[0].codeStatus,"trusted-overlap");
}
console.log("Typed claims: 2 layouts; owner/type/pair overlaps, adjacency, malformed bounds, open return hypothesis and independently reached bypass");
console.log("Emitted ROM interval audit: two relocations, speculative/descendant distinction, trusted interior edge and open graphs refused; no admission");
