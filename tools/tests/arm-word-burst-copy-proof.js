"use strict";
const {inspect,discover}=require("../arm-word-burst-copy-proof");
const assert=require("node:assert/strict");
const BASE=0x08000000;
function fixture(shift,to=0x03003000,count=4,[s,d,k,x,y,v]=[0,1,2,4,5,3],rom=Buffer.alloc(0x3000)){
    const a=0xc0+shift,l=0x120+shift,donor=0x2000+shift,p0=0x180+shift,p1=p0+4,p2=p0+8;
    const w=(p,n)=>rom.writeUInt32LE(n>>>0,p),h=(p,n)=>rom.writeUInt16LE(n,p);
    const ldr=(p,r,q,n)=>{w(p,(q>=p+8?0xe59f0000:0xe51f0000)|(r<<12)|Math.abs(q-p-8));w(q,n);};
    const br=(p,q,c=14)=>w(p,(c<<28)|0x0a000000|(((q-p-8)>>2)&0xffffff));
    ldr(a,s,p0,BASE+donor);ldr(a+4,d,p1,to);w(a+8,0xe3a00000|(k<<12)|count);
    w(a+12,0xe8b00000|(s<<16)|(1<<x)|(1<<y));w(a+16,0xe8a00000|(d<<16)|(1<<x)|(1<<y));
    w(a+20,0xe2500001|(k<<16)|(k<<12));br(a+24,a+12,1);br(a+28,l);
    ldr(l,v,p2,to);w(l+4,0xe1a0e00f);w(l+8,0xe12fff10|v);
    // Arbitrary opaque donor with one convincing Thumb BX: no payload
    // opcode should be read or made executable by the producer receipt.
    h(donor+24,0x4770);
    return {rom,a,l,donor,p0,p1,p2,to,count,lanes:[x,y]};
}
let checked=0;
for(const f of [fixture(0x000,0x03003000),fixture(0x240,0x02033100,9,[8,3,5,1,11,6])]){
    const {rom,a,l,donor,p0,p1,p2,to,count,lanes}=f,start=BASE+a;
    const rows=discover(rom,{armStarts:[start,start]});
    assert.equal(rows.length,1);
    const p=rows[0];assert.deepEqual([p.source,p.destination,p.bytes,p.iterations,p.stride],[BASE+donor,to,8*count,count,8]);
    assert.deepEqual(p.lanes,lanes);
    assert.deepEqual([p.load,p.store,p.decrement,p.loopBranch,p.launcher,p.launch,p.returnTo],
        [start+12,start+16,start+20,start+24,BASE+l,BASE+l+8,BASE+l+12]);
    assert.equal(p.coverage,"producer-only-no-payload-decode");
    assert(!Object.hasOwn(p,"instructions"));
    assert.deepEqual(discover(rom),[]); // unauthenticated bytes
    assert.deepEqual(discover(rom,{armStarts:[start+1,start+12,BASE+l]}),[]);
    assert.deepEqual(discover(rom,{armStarts:new Array(65).fill(start)}),[]);
    function edit(o,n){const b=Buffer.from(rom);b.writeUInt32LE(n>>>0,o);return b;}
    const word=o=>rom.readUInt32LE(o);
    const rejects=[
      [p0,BASE+rom.length-8],                 // donor not wholly in image
      [p0,BASE+donor+1],                      // donor not aligned
      [p0,start], [p0,BASE+l], [p0,BASE+p0],  // donor overwrites code or pools
      [p1,0x03007ff8], [p2,0x03007ff8],       // launch identity/extent
      [p2,to+1], [p2,to+4],                   // wrong ISA/entry
      [a,word(a)^0x10000000],                 // predicated producer
      [a+8,word(a+8)&~255],                  // zero iterations
      [a+8,word(a+8)|0x100],                 // rotated count unsupported
      [a+12,word(a+12)&~0x00200000],         // no writeback
      [a+16,word(a+16)|0x8000],              // PC/mismatched register list
      [a+16,word(a+12)],                     // second load, not store
      [a+20,word(a+20)^1],                   // decrement not one
      [a+20,word(a+20)^0x00100000],          // no flag update
      [a+24,word(a+24)^0x10000000],          // BEQ instead of BNE
      [a+24,word(a+24)^1],                   // back edge skips producer
      [a+28,word(a+28)^0x01000000],          // BL changes LR role
      [l+4,0xe1a0e00d],                     // LR not exact continuation
      [l+8,word(l+8)^1],                     // wrong consumed register
    ];
    for(const [o,n] of rejects){assert.equal(inspect(edit(o,n),start),null,"mutation "+o.toString(16));checked++;}
    for(const addr of [start,BASE+l,BASE+p0,BASE+p1,BASE+p2,BASE+donor]){
        assert.equal(inspect(rom,start,(p,n)=>p<=addr&&addr<p+n),null);checked++;
    }
    const opaque=edit(donor,0xe12fff1f);
    assert.deepEqual(inspect(opaque,start),p);  // producer cannot publish/deny based on donor opcodes
}
for(const [d,count] of [[0x03007ff8,4],[0x0203fff0,4],[0x03007ffc,1],[0x02001002,1]]){
    const f=fixture(0,d,count);assert.equal(inspect(f.rom,BASE+f.a),null);checked++;
}
for(const [d,count] of [[0x03007ff4,1],[0x0203fff0,2],[0x02003000,255]]){
    const f=fixture(0,d,count);assert.equal(inspect(f.rom,BASE+f.a)?.bytes,count*8);checked++;
}
const f=fixture(0,0x03001000),g=fixture(0x300,0x03001010,4,undefined,f.rom);
assert.deepEqual(discover(f.rom,{armStarts:[BASE+f.a,BASE+g.a]}),[]);
assert.equal(discover(f.rom,{armStarts:[BASE+f.a]}).length,1);
console.log("PASS 2 relocated/renamed ARM publisher seeds, "+(checked+2)+" controls; no code admission or payload decoding");
