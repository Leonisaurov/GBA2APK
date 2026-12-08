"use strict";

const assert=require("node:assert/strict"),{createHash}=require("node:crypto");
const {inspect}=require("../arm-rooted-fragment-install");
const {fixture,layouts}=require("./fragmented-wram-live");
const B=0x08000000;
const owner=(id,source,bytes)=>({id,source:B+source,bytes,provenance:"attested-immutable-rom-owner"});
const hash=x=>createHash("sha256").update(x).digest("hex");
const set=(rom,a,x)=>rom.writeUInt32LE(x>>>0,a);
const get=(rom,a)=>rom.readUInt32LE(a);
const branch=(from,to,cond)=>cond<<28|0x0a000000|(((to-from-8)>>2)&0xffffff);
const opts=(s,rom,more=[])=>({romSha256:hash(rom),destination:s.ram,bytes:12,
    thumbBl:[{address:s.ram,target:(s.ram+8)|1}],owners:[owner("lo",s.prefix,2),owner("hi",s.suffix,10),...more]});
let refused=0;
for(const s of layouts){
    const {rom,labels}=fixture(s,"complete");
    const p=inspect(rom,opts(s,rom));
    assert.equal(p.status,"composed-image-at-attested-launch",JSON.stringify(p));
    assert.equal(p.admission,false);
    assert.equal(p.destination,s.ram);
    assert.equal(p.imageReceipts,4);
    assert.deepEqual(p.intervals.map(x=>[x.destination,x.source,x.bytes,x.owner]),
        [[s.ram,B+s.prefix,2,"lo"],[s.ram+2,B+s.suffix,10,"hi"]]);
    assert.deepEqual(p.pairs,[{address:s.ram,target:(s.ram+8)|1,link:(s.ram+4)|1,
        sourceHalves:[B+s.prefix,B+s.suffix]}]);
    const deny=(r,layout=opts(s,r),reason)=> {
        const out=inspect(r,layout);
        assert.equal(out.status,"indeterminate",JSON.stringify(out));
        assert.equal(out.admission,false);
        if(reason)assert.equal(out.reason,reason);
        refused++;
    };
    for(const kind of ["missing","overwrite"]){
        const {rom:r}=fixture(s,kind);
        deny(r,opts(s,r),"incomplete-image-at-launch");
    }
    const {rom:r}=fixture(s,"complete",true); deny(r);
    const mutate=(f,reason)=>{
        const q=Buffer.from(rom);f(q);deny(q,opts(s,q),reason);
    };
    mutate(q=>set(q,0,branch(0,s.start+4,14)),"unsupported-arm-instruction");
    mutate(q=>set(q,s.start+12,branch(s.start+12,labels.reverse+4,0)));
    mutate(q=>set(q,s.start+12,branch(s.start+12,s.start,0)),"selector-edge");
    mutate(q=>set(q,s.start+16+16,0xe5801008),"dma-mmio-order");
    mutate(q=>set(q,s.start+16+4,0xe3a01000),"dma-argument-producer");
    mutate(q=>set(q,labels.join+8,0xe12fff16),"arm-launch");
    mutate(q=>set(q,labels.returned,0xe3a01000),"arm-launch");
    mutate(q=>{q[0x850]=0; },"unclassified-byte");
    const alt=Buffer.from(rom),pc=labels.reverse+4,
        altStart=0x820,literal=pc+8+(get(alt,pc)&0xfff);
    assert.equal(get(alt,literal),B+s.suffix);
    alt.copy(alt,altStart,s.suffix,s.suffix+10);
    set(alt,literal,B+altStart);
    deny(alt,opts(s,alt,[owner("identical-not-owned-by-hi",altStart,10)]),"incomplete-image-at-launch");
    const badOpt=opts(s,rom);badOpt.owners[0].source=B+s.pool;deny(rom,badOpt);
    const digest=opts(s,rom);digest.romSha256="0".repeat(64);deny(rom,digest,"input");
}
console.log("Rooted fragmented DMA3: two original all-path image proofs; "+refused+" refusals; no RAM execution");
