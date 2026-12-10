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
for(const shift of [0,0x84]){
    const rom=Buffer.alloc(0xb00),h=(p,v)=>rom.writeUInt16LE(v,p),w=(p,v)=>rom.writeUInt32LE(v>>>0,p),
        caller=0x210+shift,paint=0x320+shift,rect=0x580+shift,layer=0x640+shift,source=0x7d0+shift;
    const seq=(p,xs)=>xs.forEach((v,i)=>h(p+2*i,v));
    const bl=(p,d)=>{const v=d-p-4;seq(p,[0xf000|((v>>12)&2047),0xf800|((v>>1)&2047)]);};
    seq(caller,[0x4c05,0x1c20]);w(caller+20,ROM+source);bl(caller+4,paint);
    seq(caller+8,[0x3408,0x1c20]);bl(caller+12,paint);
    seq(paint,[0xb570,0x4646,0xb440,0xb083,0x1c05,0x7828]);
    seq(paint+14,[0x786a,0x3a01,0x0612,0x0e12,0x78ab,0x3b01,0x061b,0x0e1b]);
    seq(paint+0x3e,[0x78ec,0x9400,0x792c]);
    for(const off of [0x2a,0x4a,0x6a,0x88,0xa8,0xca,0xea,0x10e])bl(paint+off,rect);
    bl(paint+0x114,layer);seq(paint+0x118,[0xb003,0xbc08,0x4698,0xbc70,0xbc01,0x4700]);
    seq(rect,[0xb570,0xb084,0x9c08,0x9d09,0x9e0a,0x0600,0x0e00]);
    seq(layer,[0xb510,0xb081,0x0600,0x0e04,0x1c20]);
    rom.set([1,5,2,10,7,15,9,0,1,5,12,10,15,14,11,0,3,3,3,4,4,4,16,0],source);
    const q=prepareDecorations(rom);
    assert.equal(q.plans[0].size,2);
    assert.deepEqual(q.plans[0].get(ROM+source),[1,5,2,10,7,15,9]);
    assert.deepEqual(q.plans[0].get(ROM+source+8),[1,5,12,10,15,14,11]);
    assert.equal(q.sites.get(ROM+paint+0x3e),"R[4]=NativeWindowLayout.decor0(g,R[5],3);");
    assert.equal(q.sites.has(ROM+paint+0x40),false);
    for(const [at,v] of [[caller,0x4b04],[caller+8,0x340c],[caller+12,0x4600],[paint+0x38,0x2501],
        [paint+0x3e,0x79ac],[paint+0xca,0x4600],[paint+0x114,0x4600],[rect+6,0x9d08],[layer+2,0xb082]]){
        const bad=Buffer.from(rom);bad.writeUInt16LE(v,at);assert.equal(prepareDecorations(bad).plans.length,0,at.toString(16));
    }
    const invalid=Buffer.from(rom);invalid[source+8+3]=31;
    assert.equal(prepareDecorations(invalid).sites.size,0);
}
console.log("PASS 2 paired decorated rectangle relocations and 20 extra rejecting mutations");
