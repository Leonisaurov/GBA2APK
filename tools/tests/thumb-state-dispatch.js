"use strict";
const fs=require("node:fs"),assert=require("node:assert/strict"),api=require("../thumb-callback-catalog");
const dir=process.argv[2],ROM=0x08000000;
for(const [id,fn,count,base] of [[0,0x250,3,0x580],[1,0x2c8,5,0x658]]){
    const b=Buffer.alloc(0xa00),w=(p,v)=>b.writeUInt32LE(v>>>0,p),h=(p,v)=>b.writeUInt16LE(v,p),
        seq=(p,a)=>a.forEach((v,i)=>h(p+2*i,v));
    const entry=fn+4,load=entry+10,pool=(fn+0x30)&~3,veneer=fn+0xaa;
    const delta=veneer-(load+4)-4,boot=0x220;
    w(0,0xea00007e);b[0xb2]=0x96;
    w(0x200,0xe59f7000);w(0x204,0xe12fff17);w(0x208,ROM+boot+1);
    const call=fn-boot-4;seq(boot,[0xf000|((call>>12)&2047),0xf800|(call>>1&2047),0x277c,0xe7fe]);
    seq(fn,[0xb510,0x1c04,0x4800|((pool-((entry+4)&~3))/4),0x2200,0x5ea1,0x0089,0x1809,0x6809,
        0x1c20,0xf000|((delta>>12)&2047),0xf800|(delta>>1&2047),0xbc10,0xbc01,0x4700]);
    h(veneer,0x4708);w(pool,ROM+base);
    const targets=[];
    for(let i=0;i<count;i++){
        const target=0x810+i*0x10;targets.push(ROM+target+1);
        w(base+4*i,ROM+target+1);
        seq(target,[0xb500,0x2230+i,0x7102,0xbc01,0x4700]);
    }
    w(base+count*4,ROM+0x950);
    assert.deepEqual(api.inspectStateDispatch(b,load)?.targets,targets);
    for(const m of [
        x=>x.writeUInt16LE(0x0049,entry+6),x=>x.writeUInt16LE(0x5ea2,entry+4),
        x=>x.writeUInt16LE(0x4710,veneer),x=>x.writeUInt32LE(targets[0]&~1,base),
        x=>x.writeUInt32LE(ROM+1,base+count*4),x=>x.writeUInt32LE(ROM+pool+1,base+4),
        x=>x.writeUInt32LE(ROM+base+2,pool)
    ]){const x=Buffer.from(b);m(x);assert.equal(api.inspectStateDispatch(x,load),null);}
    fs.writeFileSync(`${dir}/thumb-state-dispatch-${id}.gba`,b);
    fs.writeFileSync(`${dir}/thumb-state-dispatch-${id}.expect`,[count,ROM+base].join(" ")+"\n");
}
console.log("PASS two bounded local Thumb state catalogues and 14 rejecting mutations");
