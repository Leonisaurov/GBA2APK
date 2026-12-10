"use strict";
const fs=require("node:fs"),assert=require("node:assert/strict"),api=require("../thumb-callback-catalog");
const dir=process.argv[2],ROM=0x08000000;
for(const [id,fn,limit,base] of [[0,0x2b0,3,0x590],[1,0x380,6,0x658]]){
    const b=Buffer.alloc(0xa00),w=(p,v)=>b.writeUInt32LE(v>>>0,p),h=(p,v)=>b.writeUInt16LE(v,p),
        seq=(p,a)=>a.forEach((v,i)=>h(p+2*i,v));
    const load=fn+24,pool=fn+52,veneer=fn+0xaa,caller=load+4,delta=veneer-caller-4;
    w(0,0xea00007e);b[0xb2]=0x96;
    w(0x200,0xe59f7000);w(0x204,0xe12fff17);w(0x208,ROM+fn+1);
    seq(fn,[0x2200|limit,0x2300,0x5ec8,0x2800,0xda02,0x3000|limit,0x0400,0x0c02,
        0x4800|((pool-((fn+20)&~3))/4),0x0411,0x1389,0x1809,0x6809,0x1c20,
        0xf000|((delta>>12)&2047),0xf800|((delta>>1)&2047),0x277b,0xe7fe]);
    h(veneer,0x4708);w(pool,ROM+base);
    const targets=[];
    for(let i=0;i<=limit;i++){
        const callback=0x840+(i<<4);
        targets.push(ROM+callback+1);w(base+4*i,ROM+callback+1);seq(callback,[0x2030+i,0x4770]);
    }
    assert.deepEqual(api.inspectSignedDispatch(b,load)?.targets,targets);
    for(const m of [
        x=>x.writeUInt16LE(0xda01,fn+8),x=>x.writeUInt16LE(0x3000|limit+1,fn+10),
        x=>x.writeUInt16LE(0x1309,fn+20),x=>x.writeUInt16LE(0x4710,veneer),
        x=>x.writeUInt32LE(ROM+base+2,pool),x=>x.writeUInt32LE(targets[0]-1,base),
        x=>x.writeUInt32LE(ROM+fn+1,base+4)
    ]){const x=Buffer.from(b);m(x);assert.equal(api.inspectSignedDispatch(x,load),null);}
    fs.writeFileSync(`${dir}/thumb-signed-dispatch-${id}.gba`,b);
    fs.writeFileSync(`${dir}/thumb-signed-dispatch-${id}.expect`,[limit,ROM+base].join(" ")+"\n");
}
console.log("PASS two bounded signed halfword dispatch families and 14 rejecting mutations");
