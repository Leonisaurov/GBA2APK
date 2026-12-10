"use strict";

const assert=require("node:assert/strict"), {createHash}=require("node:crypto");
const {extract}=require("../elf32-arm-initialized-data");
const hash=x=>createHash("sha256").update(x).digest("hex");
const B=0x08000000, PH=52, SH=160;
const layouts=[
    {code:0xc0,data:0x120,dst:0x02000200,off:0x200,codeFile:0x1c0,bytes:"1122334478563412"},
    {code:0x140,data:0x1e8,dst:0x03000080,off:0x250,codeFile:0x1e0,bytes:"066180f016421c59dedabbca"}
];
// Handcrafted ELF32 ARM fixtures, not outputs of a GNU ARM or Rust linker.
function make(x){
    const elf=Buffer.alloc(0x300), rom=Buffer.alloc(0x280,0xff);
    const i=(p,v)=>elf.writeUInt32LE(v>>>0,p), h=(p,v)=>elf.writeUInt16LE(v,p);
    elf.set([0x7f,0x45,0x4c,0x46,1,1,1]);
    h(16,2);h(18,40);i(20,1);i(24,B+x.code);i(28,PH);i(32,SH);i(36,0x05000000);
    h(40,52);h(42,32);h(44,2);h(46,40);h(48,4);
    const seg=(n,off,vma,lma,file,mem,flags)=>{
        [1,off,vma,lma,file,mem,flags,4].forEach((v,j)=>i(PH+32*n+4*j,v));
    };
    const sec=(n,type,flags,vma,off,size)=>{
        [0,type,flags,vma,off,size,0,0,4,0].forEach((v,j)=>i(SH+40*n+4*j,v));
    };
    const bytes=Buffer.from(x.bytes,"hex"), n=bytes.length;
    seg(0,x.codeFile,B+x.code,B+x.code,8,8,5);
    seg(1,x.off,x.dst,B+x.data,n,n+8,6);
    sec(1,1,6,B+x.code,x.codeFile,8);
    sec(2,1,3,x.dst,x.off,n);
    sec(3,8,3,x.dst+n,x.off+n,8);
    elf.writeUInt32LE(0xeafffffe,x.codeFile); elf.writeUInt32LE(0xe12fff1e,x.codeFile+4);
    elf.copy(rom,x.code,x.codeFile,x.codeFile+8); bytes.copy(elf,x.off); bytes.copy(rom,x.data);
    rom[0xb2]=0x96;
    return {elf,rom,i,h,seg,sec,n};
}
const get=({rom,elf})=>extract(rom,elf,{trustedElfSha256:hash(elf)});
const deny=(x,change,why)=>{
    const f=make(x);change(f);
    assert.deepEqual(get(f),{status:"unproved",reason:why,admission:false});
};
for(const x of layouts){
    const f=make(x),r=get(f);
    assert.equal(r.status,"layout-derived");
    assert.equal(r.admission,false);
    assert.deepEqual(r.dataLayout,{romSha256:hash(f.rom),ranges:[
        {id:"elf-data-2",kind:"initialized-data",start:B+x.data,bytes:f.n,hexBytes:x.bytes}]});
    assert.deepEqual(r.destinations,[{id:"elf-data-2",destination:x.dst,bytes:f.n,section:2,segment:1}]);
    assert(Object.isFrozen(r.dataLayout.ranges[0])&&Object.isFrozen(r.destinations[0]));
    assert.equal(extract(f.rom,f.elf).reason,"input");
    assert.equal(extract(f.rom,f.elf,{trustedElfSha256:"0".repeat(64)}).reason,"elf-identity");
    deny(x,({h})=>h(18,3),"elf-format");
    deny(x,({elf})=>elf[5]=2,"elf-format");
    deny(x,({h})=>h(16,3),"elf-format");
    deny(x,({i})=>i(32,0xfffffff8),"elf-tables");
    deny(x,({i})=>i(PH,3),"elf-runtime");
    deny(x,({i,n})=>i(PH+32+20,n-1),"elf-load");
    deny(x,({i})=>i(PH+32+28,3),"elf-load");
    deny(x,({i})=>i(SH+80+4,8),"no-initialized-data");
    deny(x,({i})=>i(SH+80+8,7),"no-initialized-data");
    deny(x,({i})=>i(SH+80+8,0x403),"no-initialized-data");
    deny(x,({i})=>i(SH+80+16,x.off+4),"data-mapping");
    deny(x,({i,n})=>i(PH+32+16,n-4),"data-mapping");
    deny(x,({i})=>i(PH+32+24,7),"data-load");
    deny(x,({i})=>i(PH+32+12,B+0xc4),"data-load");
    deny(x,({i})=>i(PH+32+12,0x0a000000+x.data),"elf-alias-load");
    deny(x,({seg,n})=>seg(0,x.off,x.dst,B+x.data,n,n,7),"data-mapping");
    deny(x,({i})=>i(PH+12,B+x.data+4),"data-load-overlap");
    deny(x,({i})=>i(PH+12,0x0c000000+x.data+4),"elf-alias-load");
    deny(x,({i})=>i(PH+8,x.dst+(x.dst<0x03000000?0x40000:0x8000)),"elf-alias-load");
    deny(x,({i})=>i(PH+8,x.dst+4),"data-load-overlap");
    deny(x,({i})=>i(PH+4,x.off+4),"data-load-overlap");
    deny(x,({i})=>i(SH+120+12,x.dst+4),"data-section-overlap");
    deny(x,({sec})=>sec(3,1,0,0,x.off+4,4),"data-section-overlap");
    deny(x,({rom,n})=>rom[x.data+n-1]^=1,"data-rom-mismatch");
    deny(x,({elf})=>elf[x.off]^=1,"data-rom-mismatch");
}
console.log("ELF32 ARM initialized data: two crafted layouts, 54 negative controls; no linker provenance inferred");
