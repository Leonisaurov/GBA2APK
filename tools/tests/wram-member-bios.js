"use strict";
const fs=require("node:fs"),assert=require("node:assert/strict"),api=require("../bios-visual-lowering");
const dir=process.argv[2],ROM=0x08000000;
for(const [id,start,wrap,from] of [[0,0x280,0x420,0x610],[1,0x2c0,0x480,0x750]]){
    const b=Buffer.alloc(0xb00),w=(p,v)=>b.writeUInt32LE(v>>>0,p),h=(p,v)=>b.writeUInt16LE(v,p);
    const bl=(p,d)=>{const x=d-p-4;h(p,0xf000|((x>>12)&2047));h(p+2,0xf800|((x>>1)&2047));};
    const lit=(p,r,a,v)=>{h(p,0x4800|(r<<8)|((a-((p+4)&~3))/4));w(a,v);};
    const delta=id?116:0x17c,values=Array.from({length:9+6*id},(_,i)=>(0x3b+i*27+id)&255), pool=start+0x40;
    w(0,0xea00007e);b[0xb2]=0x96;
    w(0x200,0xe59f7000);w(0x204,0xe12fff17);w(0x208,ROM+start+1);
    lit(start,0,pool,ROM+from);
    if(id){h(start+2,0x1c29);h(start+4,0x3100|delta);}
    else {lit(start+2,1,pool+4,delta);h(start+4,0x186c);h(start+6,0x1c21);}
    const call=start+(id?6:8);bl(call,wrap);h(call+4,0x2765);h(call+6,0xe7fe);
    h(wrap,0xdf11);h(wrap+2,0x4770);
    w(from,(values.length<<8)|0x10);
    for(let i=0,p=from+4;i<values.length;i++){if(i%8===0)b[p++]=0;b[p++]=values[i];}
    const match=x=>[...api.veneers(x).values()].flatMap(a=>a.rows).filter(p=>p.plan.wramMember);
    assert.deepEqual(match(b).map(x=>[x.plan.source,x.plan.delta,x.link]),[[ROM+from,delta,ROM+call+5]]);
    for(const m of [
        x=>x.writeUInt16LE(id?0x3103:0x180c,start+4),
        x=>x.writeUInt16LE(0xdf12,wrap),x=>x.writeUInt32LE(ROM+from+1,pool),
        x=>x.writeUInt16LE(0x4800,start+2),x=>x.writeUInt8(0x11,from),
        x=>x.writeUInt8(0x80,from+4),x=>x.writeUInt32LE(ROM+start, pool)
    ]){const bad=Buffer.from(b);m(bad);assert.equal(match(bad).length,0);}
    fs.writeFileSync(`${dir}/wram-member-${id}.gba`,b);
    fs.writeFileSync(`${dir}/wram-member-${id}.expect`,[delta,ROM+from,...values].join(" ")+"\n");
}
console.log("PASS two EWRAM member LZ77 modes and 14 rejecting mutations");
