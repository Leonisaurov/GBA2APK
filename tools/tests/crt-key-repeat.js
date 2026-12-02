"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const {closedPlans}=require("../crt-resource-audit");
for(const [n,src,dst] of [[0,0x2000,0x03000400],[1,0x2400,0x03000cbc]]){
    const b=fs.readFileSync(path.join(process.argv[2],`data-${n}.gba`)),p=0xa80+2*n,off=0x58,
        h=(p,v)=>b.writeUInt16LE(v,p),w=(p,v)=>b.writeUInt32LE(v>>>0,p),config=dst+off,pool=(p+0x80)&~3;
    const shape=[null,null,0x8811,0xb510,0x8019,null,0x881b,0x43db,0x2000,0x059b,0x0d9b,0x8013,
        null,0x8010,0x7950,0x2800,0xd00d,0x8854,0x4059,0x4221,0xd10c,0x7911,0x3901,0x0609,
        0x0e09,0x7111,0xd103,0x7991,0x401c,0x7111,0x8014,0xbc10,0xbc01,0x4700,0x8013,0x7110,0xe7f9];
    shape.forEach((op,i)=>{if(op!==null)h(p+2*i,op);});
    for(const [ii,[op,dest,value]] of [
        [0,2,0x03004000],[1,3,0x03004004],[5,3,0x04000130],[12,2,config],
    ].entries()){
        const pc=p+2*op,addr=pool+4*ii;h(pc,0x4800|(dest<<8)|((addr-((pc+4)&~3))/4));w(addr,value);
    }
    w(src+off,0x03ff0000);w(src+off+4,n?0x00193a12:0x001e3c3c);
    w(src+off+8,0xfefefefe);
    const row=x=>closedPlans(x,true)[0].rows[0],r=row(b);
    assert.equal(r.values[r.offsets.indexOf(off)],0x03ff0000);
    assert.equal(r.values[r.offsets.indexOf(off+4)],n?0x00193a12:0x001e3c3c);
    assert.equal(r.offsets.includes(off+8),false);
    for(const [at,v,wide] of [
        [p+28,0x7910,false],[p+54,0x79d1,false],[p+58,0x7151,false],
        [pool+8,0x04000132,true],[pool+4,0x03004000,true],[pool+12,config+2,true],
        [src+off,0xffff0000,true],[src+off+4,0x011e3c3c,true],[src+off+4,0x001e003c,true],
    ]){
        const bad=Buffer.from(b);if(wide)bad.writeUInt32LE(v>>>0,at);else bad.writeUInt16LE(v,at);
        const x=row(bad);assert.equal(x.offsets.includes(off),false);
        assert.equal(x.offsets.includes(off+4),false);
    }
}
console.log("PASS exact mutable keypad repeat record in two CRT layouts without adjacent words");
