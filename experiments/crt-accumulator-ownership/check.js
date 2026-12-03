"use strict";
const a=require("node:assert/strict"),receipt=require("./receipt");
const ROM=0x08000000,p=0x100,pool=0x114,raw=Buffer.alloc(0x300),base=0x03000100;
const h=(i,n)=>raw.writeUInt16LE(n,i);
h(p,0x4a04);            // LDR r2, literal #16
h(p+2,0x6853);          // LDR r3,[r2,#4]
h(p+4,0x4463);          // ADD r3,r12
h(p+6,0x6053);          // STR r3,[r2,#4]
h(p+8,0x4770);
raw.writeUInt32LE(base,pool);
const opt={site:ROM+p,blockKey:(ROM+p)|1,emittedKeys:new Set([(ROM+p)|1]),
    rows:[{role:"copy",source:ROM+0x200,destination:base,bytes:16}]};
const got=receipt(raw,opt);
a.equal(got?.kind,"mutable-additive-u32-cell");a.deepEqual(got.byteLanes,[4,5,6,7]);
const readWithoutInitializer=(i,n)=>{
    a.ok(i+n<=0x204||i>=0x208,"ownership must not inspect the backing word");
    return n===2?raw.readUInt16LE(i):raw.readUInt32LE(i);
};
a.deepEqual(receipt({length:raw.length,readUInt16LE:i=>readWithoutInitializer(i,2),
    readUInt32LE:i=>readWithoutInitializer(i,4)},opt),got);
for(const value of [0,0x89abcdef,0xffffffff,0x03001234]){
    const changed=Buffer.from(raw);changed.writeUInt32LE(value,0x204);
    a.deepEqual(receipt(changed,opt),got,"initializer bits cannot be ownership");
}
for(const [at,opcode] of [[p+6,0x46c0],[p+6,0x7003],[p+6,0x6093],[p+4,0x4497],[p+2,0x6852]]){
    const changed=Buffer.from(raw);changed.writeUInt16LE(opcode,at);
    a.equal(receipt(changed,opt),null);
}
a.equal(receipt(raw,{...opt,emittedKeys:new Set([...opt.emittedKeys,(ROM+p+2)|1])}),null);
a.equal(receipt(raw,{...opt,emittedKeys:new Set([...opt.emittedKeys,ROM+p+4])}),null);
a.equal(receipt(raw,{...opt,rows:[]}),null);
a.equal(receipt(raw,{...opt,rows:[{...opt.rows[0],bytes:7}]}),null);
a.equal(receipt(raw,{...opt,rows:[{...opt.rows[0],role:"fill"}]}),null);
a.equal(receipt(raw,{...opt,rows:[...opt.rows,{...opt.rows[0],source:ROM+0x220}]}),null);
console.log("PASS four lanes under distinct source bits; missing/mistyped store, clobber, interior, missing row and overlap refuse");
