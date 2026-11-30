"use strict";
const fs=require("node:fs"),assert=require("node:assert/strict"),{prepareDecorations}=require("../window-layout"),ROM=0x08000000;
const dir=process.argv[2];
for(const [i,entry,frame,fill,activate,data] of [[0,0x240,0x310,0x4a0,0x550,0x720],[1,0x2a8,0x370,0x4f0,0x640,0x780]]){
    const b=Buffer.alloc(0x900),h=(p,v)=>b.writeUInt16LE(v,p),w=(p,v)=>b.writeUInt32LE(v>>>0,p),
        seq=(p,ops)=>ops.forEach((x,j)=>h(p+2*j,x));
    const bl=(p,d)=>{const x=d-p-4;seq(p,[0xf000|((x>>12)&2047),0xf800|(x>>1&2047)]);};
    const first=[i+1,3+i,7+i,14,8,2],t=16+i*16;
    w(0,0xea00007e);b[0xb2]=0x96;
    w(0x200,0xe59f7000);w(0x204,0xe12fff17);w(0x208,ROM+entry+1);
    h(entry,0x4803);w(entry+16,ROM+data);bl(entry+2,frame);seq(entry+6,[0x2776,0xe7fe]);
    seq(frame,[0xb570,0xb083,0x1c06,0x7830,0x7871,0x1e4a,0x0612,0x0e12,0x78b4,0x1e63,0x061b,0x0e1b,0x78f5,
        0x1949,0x3101,0x0609,0x0e09,0x9100,0x7931,0x1864,0x3401,0x0624,0x0e24,0x9401,0x2102,0x9102,0x2100,
        0,0,0x7830,0,0,0xb003,0xbc70,0xbc01,0x4700]);
    bl(frame+54,fill);bl(frame+60,activate);
    seq(fill,[0xb570,0xb084,0x9c08,0x9d09,0x9e0a,0x0600,0x0e00,0xb004,0xbc70,0xbc10,0x4720]);
    seq(activate,[0xb510,0xb081,0x0600,0x0e04,0x1c20,0x4903,0x6008,0xb001,0xbc10,0xbc02,0x4708]);
    w(activate+24,0x02002400);
    b.set(first,data);h(data+6,t);
    const got=prepareDecorations(b);
    assert.deepEqual(got.plans[0].get(ROM+data),[...first,t]);assert.equal(got.sites.size,6);
    for(const m of [
        x=>x[data+1]=0,x=>x[data+4]=27,x=>x[data+3]=0,x=>x.writeUInt16LE(1000,data+6),
        x=>x.writeUInt16LE(0x9d0a,fill+6),x=>x.writeUInt16LE(0x7811,frame+36)
    ]){const bad=Buffer.from(b);m(bad);assert.equal(prepareDecorations(bad).sites.size,0);}
    fs.writeFileSync(`${dir}/window-decoration-${i}.gba`,b);
    fs.writeFileSync(`${dir}/window-decoration-${i}.expect`,[ROM+data,...first.slice(0,5)].join(" ")+"\n");
}
console.log("PASS two standalone window geometries and 12 rejecting mutations");
