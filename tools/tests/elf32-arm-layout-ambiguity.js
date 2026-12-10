"use strict";

const assert=require("node:assert/strict"),path=require("node:path"),
    {createHash}=require("node:crypto");
const {extract}=require(process.env.GBA_ELF_LAYOUT_EXTRACTOR||
    path.join(__dirname,"../elf32-arm-initialized-data.js"));
const B=0x08000000,sha=b=>createHash("sha256").update(b).digest("hex");

function build(i,{vma,flags=6,type=1}={}){
    const src=B+(i?0x3a0:0x2c0),dst=i?0x03001830:0x0200314c,
        n=i?20:12,boundary=i?0x24a:0x1cd,raw=0x600,sh=0x80,extra=raw+0x80;
    const rom=Buffer.alloc(0x600,0xff);
    rom[0xb2]=0x96;
    for(let k=0;k<n;k++)rom[src-B+k]=(k*73+19+i*11)&255;
    const elf=Buffer.alloc(0x800),h=(at,v)=>elf.writeUInt16LE(v,at),w=(at,v)=>elf.writeUInt32LE(v,at);
    const row=(at,fields)=>fields.forEach((v,k)=>w(at+4*k,v));
    elf.set([0x7f,0x45,0x4c,0x46,1,1,1]);
    h(16,2);h(18,40);w(20,1);w(24,B);w(28,52);w(32,sh);
    h(40,52);h(42,32);h(44,2);h(46,40);h(48,vma===undefined?3:4);
    row(52,[1,0x180,B,B,boundary,boundary,5,1]);rom.copy(elf,0x180,0,boundary);
    row(84,[1,raw,dst,src,n,n,6,4]);
    row(sh+40,[0,1,6,B,0x180,boundary,0,0,1,0]);
    row(sh+80,[0,1,3,dst,raw,n,0,0,4,0]);
    rom.copy(elf,raw,src-B,src-B+n);
    if(vma!==undefined){
        // A second role in the section table, but no competing PT_LOAD
        // or file interval exists for this section.
        row(sh+120,[0,type,flags,vma,extra,4,0,0,4,0]);
        elf.set([0x1e,0xff,0x2f,0xe1],extra);
    }
    return {rom,elf,src,dst,n};
}
const read=({rom,elf})=>extract(rom,elf,{trustedElfSha256:sha(elf)});
const stock=process.argv.includes("--expect-stock-gap");
let denied=0;
for(const i of [0,1]){
    const f=build(i),base=read(f);
    assert.equal(base.status,"layout-derived",base.reason);
    assert.equal(base.admission,false);
    assert.deepEqual(base.destinations.map(x=>[x.destination,x.bytes]),[[f.dst,f.n]]);
    assert.equal(base.dataLayout.ranges[0].start,f.src);
    for(const placement of [{vma:f.src},{vma:f.src+f.n-4,type:8,flags:3},
        {vma:f.src+0x02000000+4},{vma:f.src+0x04000000+f.n-4}]){
        const p=read(build(i,placement));
        if(stock)assert.deepEqual(p,base);
        else assert.deepEqual(p,{status:"unproved",reason:"data-rom-section-overlap",admission:false});
        denied++;
    }
    for(const neighbor of [{vma:f.src-4},{vma:f.src+f.n},
        {vma:f.src+f.n+0x02000000},{vma:f.src,flags:0}]){
        assert.deepEqual(read(build(i,neighbor)),base,"a distinct physical lane or non-ALLOC metadata is not a conflict");
    }
}
console.log("ELF mapped owner: 2 relocated layouts, "+denied+(stock?" stock ambiguities reproduced":" scoped ROM role refusals")+", 8 non-conflicting controls");
