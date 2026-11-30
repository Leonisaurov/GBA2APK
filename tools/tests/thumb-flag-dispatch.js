"use strict";
const fs=require("node:fs"),assert=require("node:assert/strict"),api=require("../thumb-callback-catalog");
const dir=process.argv[2],ROM=0x08000000;
for(const [id,fn,base,thunk] of [[0,0x240,0x540,0x730],[1,0x2a0,0x67c,0x770]]){
    const b=Buffer.alloc(0x900),w=(p,v)=>b.writeUInt32LE(v>>>0,p),h=(p,v)=>b.writeUInt16LE(v,p),
        seq=(p,a)=>a.forEach((v,i)=>h(p+2*i,v));
    const pool=fn+0x44,load=fn+(id?12:14);
    w(0,0xea00007e);b[0xb2]=0x96;
    w(0x200,0xe59f7000);w(0x204,0xe12fff17);w(0x208,ROM+fn+1);
    if(!id)seq(fn,[0x4a10,0x1c05,0x3510,0x7829,0x2004,0x4008,0x1880,0x6801]);
    else seq(fn,[0x4810,0x7821,0x0709,0x0fc9,0x0089,0x1809,0x6809]);
    const delta=thunk-(load+4)-4;
    seq(load+2,[0x1c20,0xf000|((delta>>12)&2047),0xf800|((delta>>1)&2047),0x2779,0xe7fe]);
    h(thunk,0x4708);w(pool,ROM+base);
    const callbacks=[thunk+0x20,thunk+0x34];
    for(let i=0;i<2;i++){w(base+4*i,ROM+callbacks[i]+1);seq(callbacks[i],[0x2051+i,0x4770]);}
    assert.deepEqual(api.inspectFlagDispatch(b,load)?.targets,callbacks.map(x=>ROM+x+1));
    for(const m of [
        x=>x.writeUInt16LE(0x4710,thunk),x=>x.writeUInt16LE(0x1c22,load+2),
        x=>x.writeUInt32LE(ROM+base,base),x=>x.writeUInt32LE(ROM+base+2,pool),
        x=>x.writeUInt32LE(ROM+pool+1,base+4),x=>x.writeUInt16LE(0,callbacks[1]),
        x=>x.writeUInt16LE(id?0x0009:0x2008,fn+(id?4:8))
    ]){const changed=Buffer.from(b);m(changed);assert.equal(api.inspectFlagDispatch(changed,load),null);}
    fs.writeFileSync(`${dir}/thumb-flag-dispatch-${id}.gba`,b);
    fs.writeFileSync(`${dir}/thumb-flag-dispatch-${id}.expect`,[ROM+base,id].join(" ")+"\n");
}
console.log("PASS two Thumb flag-indexed callback proofs and 14 rejecting mutations");
