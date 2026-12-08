"use strict";
const assert=require("node:assert/strict"),{inspect}=require("../arm-relative-destination-table"),
    {buildLedger}=require("../typed-immutable-rom-ledger");
const B=0x08000000,u=x=>x>>>0;
const layouts=[
    {start:0x1c0,source:0x410,targets:[0x154,0x280],fallback:0x1a0,index:0,base:4,sc:1,out:5,ram:0x02000000,imm:0x402},
    {start:0x348,source:0x239,targets:[0x420,0x210,0x474],fallback:0x493,index:4,base:2,sc:10,out:6,ram:0x03000000,imm:0x403}
];
function armB(site,to,c){assert((to-site-8)%4===0);return u((c<<28)|0x0a000000|(((to-site-8)>>2)&0xffffff));}
function fixture(s){
    const rom=Buffer.alloc(0x620,0xff), data=(s.source+3)&~3,fallback=(s.fallback+3)&~3,
        n=s.targets.length, start=s.start, end=start+4*(2*n+4),
        w=(p,v)=>rom.writeUInt32LE(u(v),p),base=B+s.start,site=B+end;
    w(0,armB(0,start,14));rom[0xb2]=0x96;
    w(start,0xe3a00000|(s.base<<12)|s.imm);
    const cells=s.targets.map((to,i)=>{
        const at=start+4+8*i,literal=data+4*i,d=literal-at-8,value=u(to-end-8);
        assert(Math.abs(d)<0x1000);
        w(at,0xe51f0000|(s.sc<<12)|(d>=0?1<<23:0)|Math.abs(d));
        w(at+4,0xe5800000|(s.base<<16)|(s.sc<<12)|4*i);
        w(literal,value);w(to,0xe3a07040+i);w(to+4,0xeafffffe);
        return {address:B+literal,width:4,value};
    });
    w(end-12,0xe3500000|(s.index<<16)|(n-1));
    w(end-8,armB(end-8,fallback,8));w(fallback,0xeafffffe);
    w(end-4,0xe7900100|(s.base<<16)|(s.out<<12)|s.index);
    w(end,0xe08ff000|s.out);
    const claim={id:"offsets",owner:"synthetic table",type:"immutable-table",
        start:B+data,bytes:n*4,cells};
    const args={ingress:{root:B,complete:true,resetRooted:true,entryPredecessor:B,
        from:new Map(Array.from({length:2*n+5},(_,k)=>[base+4*k,new Set([k?base+4*(k-1):B])]))},
        stable:{from:base,to:site,table:s.ram,bytes:n*4,noAsyncGuestMutation:true},
        sourceClaims:new Map(cells.map(c=>[c.address,claim.id])),ledger:buildLedger(rom,{claims:[claim]})};
    return {rom,w,args,claim,site,end,fallback:B+fallback};
}
let passed=0,refused=0;
for(const spec of layouts){
    const a=fixture(spec), proof=inspect(a.rom,a.site,a.args);
    assert.deepEqual(proof,{admission:false,begin:B+spec.start,site:a.site,
        fallback:a.fallback,table:spec.ram,bytes:spec.targets.length*4,index:spec.index,state:"ARM",
        entries:spec.targets.map((target,slot)=>({slot,literal:a.claim.cells[slot].address,
            offset:target-a.end-8,target:B+target})),targets:spec.targets.map(target=>B+target)});
    assert(proof.entries.some(e=>e.offset<0)&&proof.entries.some(e=>e.offset>0));
    passed++;
    const fails=change=>{
        const c=fixture(spec);change(c);
        assert.equal(inspect(c.rom,c.site,c.args),null);
        refused++;
    };
    fails(c=>c.args.ingress.complete=false);
    fails(c=>c.args.ingress.resetRooted=false);
    fails(c=>c.args.ingress.from.get(c.site-4).add(B+0x100));
    fails(c=>c.args.ingress.from.delete(c.site-12));
    fails(c=>c.w(0,armB(0,spec.start+4,14)));
    fails(c=>c.w(c.end-8,armB(c.end-8,c.fallback-B,2))); // unsigned >= is wrong
    fails(c=>c.w(c.end-8,armB(c.end-8,c.end,8))); // OOB enters dispatch
    fails(c=>c.w(c.end-12,0xe3500000|(spec.index<<16)|0x10));
    fails(c=>c.w(c.end-4,c.rom.readUInt32LE(c.end-4)^0x80)); // wrong scale
    fails(c=>c.w(c.end,0x108ff000|spec.out)); // conditional ADD
    fails(c=>c.w(spec.start+8,c.rom.readUInt32LE(spec.start+8)|4)); // hole + duplicate slot
    fails(c=>c.w(spec.start+8,c.rom.readUInt32LE(spec.start+8)|0x200000)); // writeback
    fails(c=>c.w(spec.start+4,c.rom.readUInt32LE(spec.start+4)^(1<<24))); // post-index source
    fails(c=>c.w(spec.start,0xe3a00000|(spec.base<<12)|0x602)); // uncanonical mirror
    fails(c=>c.args.stable.noAsyncGuestMutation=false); // IRQ/DMA interference
    fails(c=>c.args.stable.bytes+=4);
    fails(c=>c.args.sourceClaims.delete(c.claim.start));
    fails(c=>c.args.sourceClaims.set(c.claim.start,"unknown"));
    fails(c=>c.args.ledger=buildLedger(c.rom,{claims:[c.claim],
        protectedSpans:[{start:c.claim.start+0x02000000,bytes:1}]}));
    fails(c=>c.args.ledger=buildLedger(c.rom,{claims:[c.claim,{id:"contender",owner:"other role",
        type:"immutable-descriptor",start:c.claim.start,bytes:4,cells:[c.claim.cells[0]]}]}));
    fails(c=>c.w(c.claim.start-B,c.claim.cells[0].value^4)); // forged original digest
    // Targets landing in the corridor, in literal data or at an unaligned address.
    for(const target of [c=>c.end-4,c=>c.claim.start-B,c=>spec.targets[0]+1])fails(c=>{
        const value=u(target(c)-c.end-8);c.claim.cells[0].value=value;
        c.w(c.claim.start-B,value);c.args.ledger=buildLedger(c.rom,{claims:[c.claim]});
    });
}
console.log(`ARM relative table: ${passed} original-byte relocated complete proofs, ${refused} refusals`);
