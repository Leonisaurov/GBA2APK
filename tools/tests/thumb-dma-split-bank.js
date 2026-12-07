"use strict";
const assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {discoverArmStartupBanks,proveArmStartupBanks,emitJava}=require("../crt-resource-audit");

function fixture({split=true,mode=0x8000,count=mode===0x8400?1:2,dst=0x03000100,
    entry=dst|1,countStore=0x8103,ctrlStore=0x8144}={}){
    const b=Buffer.alloc(0x200), h=(p,v)=>b.writeUInt16LE(v,p), w=(p,v)=>b.writeUInt32LE(v>>>0,p);
    w(0,0xea00002e);
    const ops=split?[0x480f,0x4910,0x4a10,0x2300|(count&255),0x4c10,0x6001,0x6042,countStore,ctrlStore,0x4d0f,0x4728]:
        [0x480f,0x4910,0x4a10,0x4b11,0x6001,0x6042,0x6083,0x4d10,0x4728];
    ops.forEach((x,i)=>h(0xc0+2*i,x));
    w(0x100,0x040000d4); w(0x104,0x08000120); w(0x108,dst);
    w(0x10c,split?mode:(mode<<16)|count); w(0x110,entry);
    h(0x120,0x202a); h(0x122,0x4770);
    return b;
}

const [word]=proveArmStartupBanks(fixture({split:false}));
assert.ok(word);
assert.equal(word.site,0x080000cc);
assert.equal(word.dma.half,undefined);
const positives=[];
for(const mode of [0x8000,0x8400])for(const dst of [0x03000100,0x02000100]){
    const [plan,...extra]=proveArmStartupBanks(fixture({mode,dst}));
    assert.equal(extra.length,0);
    assert.ok(plan);
    assert.deepEqual(plan.dma,{base:0,value:4,half:true});
    assert.equal(plan.source,0x08000120);
    assert.equal(plan.dest,dst);
    assert.equal(plan.bytes,4);
    assert.equal(plan.site,0x080000d0);
    assert.equal(plan.control>>>16,mode);
    assert.deepEqual(plan.entryPoints,[dst|1]);
    assert.deepEqual(plan.spans,[0,4]);
    assert.deepEqual(plan.literals,[]);
    assert.deepEqual(plan.instructions.map(x=>[x.offset,x.thumb,x.width]),[[0,true,2],[2,true,2]]);
    positives.push(plan);
}
for(const fixtureArgs of [
    {mode:0x9000}, // HBlank is not immediate.
    {mode:0xc000}, // IRQ delivery is not claimed by the specialized path.
    {mode:0x8100}, // fixed source cannot be represented by this bank.
    {count:0}, // hardware zero-count expansion is deliberately not inferred.
    {count:1,mode:0x8000}, // insufficient aligned Thumb closure.
    {entry:0x03000105}, // no proven execution entry in the bank.
    {countStore:0x8143}, // wrong halfword order.
    {countStore:0x46c0}, // absent count store (for example a jump bypasses it).
    {ctrlStore:0x814c}, // not the same port register.
    {dst:0x03007ffc}, // IRQ vector is not a valid bank destination.
]){
    const rom=fixture(fixtureArgs);
    assert.deepEqual(discoverArmStartupBanks(rom),[],JSON.stringify(fixtureArgs));
    assert.deepEqual(proveArmStartupBanks(rom),[],JSON.stringify(fixtureArgs));
}
{
    const onlyPointer=fixture();
    onlyPointer.writeUInt16LE(0x46c0,0xd4); // remove the actual BX; keep its former pointer literal.
    assert.deepEqual(discoverArmStartupBanks(onlyPointer),[]);
}

const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-thumb-split-test-"));
try{
    emitJava(tmp,[],[],[word,positives[0]]);
    const java=fs.readFileSync(path.join(tmp,"NativeCrtData.java"),"utf8");
    assert.match(java,/armBank0\(Game g\)\{return g\.writeProvenDmaRamBank\(g\.R\[0\]\+8,g\.R\[3\],/);
    assert.match(java,/armBank1\(Game g\)\{return g\.writeProvenDmaRamHalf\(g\.R\[0\]\+10,g\.R\[4\],0x8000120,0x3000100,0x80000002,new int\[\]\{0,4\},new int\[\]\{\},new int\[\]\{\}\)/);
    assert.doesNotMatch(java,/202a|4770/); // emitted proof contains no guest instruction bytes.
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
console.log("Thumb split DMA3: 4 positive bank proofs, 11 negative cases, width-preserving AOT guard, word-path parity");
