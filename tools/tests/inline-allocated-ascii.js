"use strict";
const fs=require("node:fs"),assert=require("node:assert/strict"),
    inspect=require("../bounded-scalar-fields").inlineAllocatedAscii;
const [out]=process.argv.slice(2),ROM=0x08000000;
for(const [id,entry,newFn,malloc,core,fill,chunk,obj,src,dst,regs,size,offset] of [
    [0,0x230,0x520,0x620,0x700,0x8a0,0x02008000,4,3,2,[0,1],44,24],
    [1,0x2a2,0x548,0x660,0x740,0x8d0,0x0200a204,7,3,5,[0,2],100,80],
]){
    const b=Buffer.alloc(0xd00),h=(p,v)=>b.writeUInt16LE(v,p),w=(p,v)=>b.writeUInt32LE(v>>>0,p);
    const seq=(p,...os)=>os.forEach((v,i)=>h(p+2*i,v));
    const lit=(p,r,q,v)=>{const d=q-((p+4)&~3);assert.equal(d&3,0);h(p,0x4800|(r<<8)|(d>>>2));w(q,v);};
    const bl=(p,t)=>{const d=t-p-4;seq(p,0xf000|(d>>12&2047),0xf800|(d>>1&2047));};
    const bTo=(p,t)=>h(p,0xe000|((t-p-4)>>1&2047));
    const refs=(entry+0x50)&~3,string=0xb20+id*0x30,initPtr=0x03000200+id*0x80;
    const data=id?"Node-914":"bench-42",mask=regs.reduce((n,r)=>n|1<<r,0);
    w(0,0xea00007e);b[0xb2]=0x96;w(0x200,0xe59fc000);w(0x204,0xe12fff1c);w(0x208,ROM+entry+1);

    lit(entry,0,refs,size);bl(entry+2,newFn);seq(entry+6,obj,0x2100);
    lit(entry+10,2,refs+4,size);bl(entry+12,fill);
    // Layout uses the real semantic steps; the optional second fill
    // changes a different field within the same allocation.
    let setup=entry+16;
    if(id){
        seq(setup+2,0x2200|4,0x2100);
        lit(setup,6,refs+16,12);h(setup+6,0x1800|(6<<6)|(obj<<3));bl(setup+8,fill);setup+=12;
    }
    lit(setup,dst,refs+8,offset);lit(setup+2,src,refs+12,ROM+string);
    h(setup+4,0x1800|(obj<<6)|(dst<<3)|dst);
    const copy=setup+6;
    seq(copy,0xc800|(src<<8)|mask,0xc000|(dst<<8)|mask,0x7800|(src<<3)|src,0x7000|(dst<<3)|src,0xe7fe);
    b.write(data,string,"ascii");

    // The generated test's allocator implements the witnessed ABI on
    // a small private heap chunk. Both aligned-return header layouts
    // execute the same size normalization and returned-pointer code.
    seq(newFn,0xb510,0x1e04,0xd100,0x3401,0x0020,0,0,0x2800,0xd002,0xbc10,0xbc02,0x4708,
        0,0,0x2800,0xd101,0,0,0,0,0xe7ee,0x4700);
    bl(newFn+10,malloc);bl(newFn+24,fill);bl(newFn+32,fill);bl(newFn+36,newFn+42);
    seq(malloc,0xb510,0,0x0001,0x6818,0,0,0xbc10,0xbc02,0x4708);
    lit(malloc+2,3,malloc+0x24,initPtr);bl(malloc+8,core);
    seq(core,0xb5f7,0x2203,0x1ccb,0x4393,0x3308,0x0005,0x001f,0x2b0c,0xd234,0x270c,0x42b9,0xd833);
    lit(core+24,0,core+0x110,chunk);h(core+26,0x0004);bTo(core+28,core+0xfa);
    seq(core+0x7c,0x2b00,0xdac9,0x230c,0x602b,0x2000,0xbcfe,0xbc02,0x4708);
    seq(core+0x96,0x6027,0x19e2);
    seq(core+0xba,0x0020,0x2207,0x300b,0x1d23,0x4390,0x1ac2,0x4298,0xd0dd,0x1a1b,0x50a3,0xe7da);
    seq(core+0xfa,0x6007,0xe7da);
    seq(fill,0x2a00,0xd003,0x7001,0x3001,0x3a01,0xd1fb,0x4770);
    h(fill+10,0xd1fb);

    const proof=inspect(b);
    assert.deepEqual(proof.plans,[{source:ROM+string,site:ROM+copy,offset,size}]);assert.equal(proof.sites.size,2);
    for(const change of [
        x=>x.writeUInt8(255,string+3),                                 // non-ASCII
        x=>x.writeUInt8(1,string+8),                                  // missing NUL
        x=>x.writeUInt32LE(size-4,refs+8),                            // field crosses extent
        x=>x.writeUInt32LE(size+4,refs+4),                            // setup does not use the allocation extent
        x=>x.writeUInt16LE(0x2201,core+2),                            // unrelated allocator
        x=>x.writeUInt16LE(0x46c0,newFn+40),                          // different allocation failure path
        x=>x.writeUInt16LE(0x4600,copy+4),                            // missing terminator load
        x=>x.writeUInt16LE((0xc000|(dst<<8)|mask)^1,copy+2),           // register-pair mismatch
        x=>x.writeUInt32LE(ROM+refs+12,refs+12),                      // source overlaps literal pool
        ...(id?[x=>x.writeUInt32LE(size-1,refs+16)]:[]),               // second fill would leave object
    ]){
        const mutant=Buffer.from(b);change(mutant);assert.equal(inspect(mutant).plans.length,0);
    }
    const object=(chunk+11)&~7;
    fs.writeFileSync(`${out}/inline-ascii-${id}.gba`,b);
    fs.writeFileSync(`${out}/inline-ascii-${id}.expect`,[object,obj,src,dst,offset,size,ROM+setup+1,ROM+string,data].join(" ")+"\n");
}
console.log("PASS two allocated inline ASCII copies and 19 rejecting mutations");
