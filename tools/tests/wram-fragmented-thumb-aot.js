"use strict";
const assert=require("node:assert/strict"),{createHash}=require("node:crypto");
const {stage}=require("../wram-fragmented-thumb-aot");
const {inspect}=require("../arm-rooted-fragment-install");
const {prove}=require("../aot-fragmented-wram-install");
const {createState}=require("../wram-code-image-receipts");
const {fixture,layouts}=require("./fragmented-wram-live");
const B=0x08000000;
const owner=(id,source,bytes)=>({id,source,bytes,provenance:"attested-immutable-rom-owner"});
function headsFor(virtual,declared,specs){
    return specs.map(([n,width,target])=>({address:virtual+n,width,isa:"Thumb",
        origins:Array.from({length:width},(_,i)=>{
            const lane=n+i,f=declared.find(f=>lane>=f.offset&&lane<f.offset+f.bytes);
            return {owner:f.id,source:f.source+lane-f.offset,writer:f.physical+f.offset,writerBytes:f.bytes};
        }),...(width===4?{target,link:(virtual+n+4)|1}:{})}));
}
let checks=0,declines=0;
function inspectCandidate(rom,p,heads){
    const ok=stage(rom,p,heads);
    assert.equal(ok.status,"candidate-thumb-aot",JSON.stringify(ok));
    assert.equal(ok.admission,false);assert(Object.isFrozen(ok.rows));assert.match(ok.imageId,/^[a-f0-9]{64}$/);
    const pair=p.pairs[0], row=ok.rows[0];
    assert.deepEqual([row.key,row.targetKey,row.continuationKey,row.bytes],[pair.address|1,pair.target,pair.link,4]);
    assert.equal(row.emit,`R[14] = ${pair.link}u; R[15] = 0x${(pair.target&~1).toString(16).padStart(8,"0")}; goto gba_dispatch;`);
    assert.equal(stage(rom,p,[...heads].reverse()).imageId,ok.imageId);
    const state=createState(ok.receiptModel);
    assert(state);assert.equal(state.check(ok.receiptModel,row.key),false);
    for(const f of p.intervals)assert(state.complete(f));
    assert(state.check(ok.receiptModel,row.key));
    checks++;
    const deny=(f,reason)=>{
        const copy=Buffer.from(rom),q=structuredClone(p),hs=structuredClone(heads);
        f(copy,q,hs);
        const result=stage(copy,q,hs);
        assert.equal(result.status,"indeterminate",JSON.stringify(result));assert.equal(result.admission,false);
        assert(!("rows" in result));assert(!("receiptModel" in result));
        if(reason)assert.equal(result.reason,reason);
        declines++;
    };
    deny((r,q)=>r.writeUInt16LE(0x46c0,q.pairs[0].sourceHalves[0]-B),"split-bl-encoding");
    deny((r,q)=>r.writeUInt16LE(0xe800,q.pairs[0].sourceHalves[1]-B),"split-bl-encoding");
    deny((r,q)=>{const off=q.pairs[0].sourceHalves[1]-B;r.writeUInt16LE(r.readUInt16LE(off)^1,off);},"split-bl-route");
    deny((r,q)=>{const off=q.pairs[0].sourceHalves[0]-B;r.writeUInt16LE(r.readUInt16LE(off)^1,off);},"split-bl-route");
    deny((r,q)=>q.pairs[0].sourceHalves.reverse(),"split-bl-origins");
    deny((r,q,h)=>{const i=h.find(x=>x.address===(q.pairs[0].target&~1));r.writeUInt16LE(0xf800,i.origins[0].source-B);},"instruction-bytes");
    deny((r,q,h)=>h.find(x=>x.address===q.pairs[0].address).origins[3].source--,"instruction-origin");
    deny((r,q,h)=>h.splice(h.findIndex(x=>x.address===(q.pairs[0].link&~1)),1),"missing-entry");
    return ok;
}
for(const s of layouts){
    const {rom}=fixture(s,"complete");
    const data=[{id:"lo",offset:0,source:B+s.prefix,physical:s.ram,bytes:2},
                {id:"hi",offset:2,source:B+s.suffix,physical:s.ram,bytes:10}];
    const target=(s.ram+8)|1;
    const idea=inspect(rom,{romSha256:createHash("sha256").update(rom).digest("hex"),destination:s.ram,bytes:12,
        thumbBl:[{address:s.ram,target}],owners:data.map(d=>owner(d.id,d.source,d.bytes))});
    const hs=headsFor(s.ram,data,[[0,4,target],[4,2],[6,2],[8,2],[10,2]]);
    const candidate=inspectCandidate(rom,idea,hs);
    // Byte-identical image at a different logical mirror is a different
    // translation: relative PC, link and target preserve the virtual alias.
    const delta=s.mirror, shifted=structuredClone(idea);
    shifted.launchKey+=delta;
    shifted.pairs=shifted.pairs.map(p=>({...p,address:p.address+delta,target:p.target+delta,link:p.link+delta}));
    const mirror=inspectCandidate(rom,shifted,headsFor(s.ram+delta,data,[[0,4,target+delta],[4,2],[6,2],[8,2],[10,2]]));
    assert.notEqual(mirror.imageId,candidate.imageId);
}
// Independent signed negative, deliberately placing the split BL after two
// halfword heads so the backwards encoded target remains inside the image.
{
    const r=Buffer.alloc(0x400,0xff), dest=0x02003240, a=B+0x240,b=B+0x340;
    for(const [at,op] of [[a,0x2742],[a+2,0x46c0],[a+4,0xf7ff],[b,0xfffc],[b+2,0x46c0],[b+4,0x4770]])
        r.writeUInt16LE(op,at-B);
    const data=[{id:"prefix",offset:0,source:a,physical:dest,bytes:6},
                {id:"suffix",offset:6,source:b,physical:dest,bytes:6}];
    const launch=B+0xd0, start=B+0xc0, target=dest|1;
    const effects=data.map((d,i)=>({kind:"copy",site:start+4*i,owner:d.id,
        source:d.source,destination:dest+d.offset,bytes:d.bytes,provenance:"attested-rom-to-wram-transfer"}));
    const plan=prove(r,{complete:true,roots:[start],owners:data.map(d=>owner(d.id,d.source,d.bytes)),
        blocks:[{start,end:launch,edges:[launch],effects},{start:launch,end:launch+4,edges:[],effects:[],
            launch:{key:target,provenance:"attested-decoded-thumb-launch"}}]},
        {at:launch,destination:dest,bytes:12,launchKey:target,thumbBl:[{address:dest+4,target}]});
    inspectCandidate(r,plan,headsFor(dest,data,[[0,2],[2,2],[4,4,target],[8,2],[10,2]]));
}
console.log("WRAM fragmented Thumb AOT: "+checks+" exact build-time candidates and "+declines+" atomic byte/route refusals; no runtime admission");
