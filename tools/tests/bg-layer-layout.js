"use strict";
const fs=require("node:fs"),assert=require("node:assert/strict"),api=require("../bg-layer-layout");
const dir=process.argv[2],ROM=0x08000000;
for(const [id,entry,fn,src] of [[0,0x220,0x350,0x640],[1,0x220,0x3b0,0x750]]){
    const b=Buffer.alloc(0x1200),w=(p,v)=>b.writeUInt32LE(v>>>0,p),h=(p,v)=>b.writeUInt16LE(v,p);
    const seq=(p,ops)=>ops.forEach((v,i)=>h(p+i*2,v));
    const bl=(p,to)=>{const dx=to-p-4;h(p,0xf000|((dx>>12)&2047));h(p+2,0xf800|((dx>>1)&2047));};
    const branch=(p,to)=>h(p,0xe000|(((to-p-4)>>1)&2047));
    const lit=(p,r,at,v)=>{h(p,0x4800|(r<<8)|((at-((p+4)&~3))/4));w(at,v);};
    const count=2+id,dst=0x03004d00+id*0x400,pool=fn+0xd0;
    w(0,0xea00007e);b[0xb2]=0x96;
    w(0x200,0xe59f0000);w(0x204,0xe12fff10);w(0x208,ROM+entry+1);
    lit(entry,1,0x258,ROM+src);h(entry+2,0x2000|id);h(entry+4,0x2200|count);bl(entry+6,fn);
    h(entry+10,0x276e);h(entry+12,0xe7fe);
    const nops=fn+0xfc;h(nops,0x4770);
    seq(fn,[0xb5f0,0x4657,0x464e,0x4645,0xb4e0,0xb084,0x1c0d,0x0600,0x0e00,0x0612,0x0e14,
        0,0,0,0,0x2c00,0xd04b,0x2700,0,0x4681,0x1c2e,0,0x4692,0x46a0,
        0x6834,0x07a0,0x0f85,0x2d03,0xd838,0x0721,0x0f89,0x05e2,0x0ed2,
        0x0563,0x0f9b,0x0520,0x0fc0,0x9000,0x04a0,0x0f80,0x9001,
        0x4648,0x19c0,0x6004,0x3704,0x464b,0x3340,0]);
    branch(fn+94,fn+0x62);
    seq(fn+0x62,[0x6832,0x0212,0x0d92,0x8818,0,0x1c29,0x4008,0x4310,0x8018,0]);
    branch(fn+0x74,fn+0x9e);
    seq(fn+0x9e,[0x6830,0x0700,0x0f80,0x0180,0x4450,0x2101,0x7001]);
    bl(fn+22,nops);bl(fn+26,nops);lit(fn+36,0,pool,dst);lit(fn+42,2,pool+4,dst+0x80);lit(fn+0x6a,5,pool+8,0xfffffc00);
    seq(fn+0xac,[0x3604,0x2001,0x4240,0x4480,0x4642,0x2a00,0xd1ba,0xb004,0xbc38,
        0x4698,0x46a1,0x46aa,0xbcf0,0xbc01,0x4700]);
    const values=Array.from({length:count},(_,i)=>i|((i+1)<<2)|((5+3*i)<<4)|((2-i)<<9)|(id<<11)|(i<<12)|((100+10*i)<<14));
    values.forEach((v,i)=>w(src+4*i,v));
    const a=api.prepare(b);
    assert.equal(a.sites.size,3);assert.equal(a.plans[0].rows.size,1);
    for(const m of [
        x=>x.writeUInt16LE(0x2a00,entry+4),x=>x.writeUInt16LE(0x2205,entry+4),
        x=>x.writeUInt32LE(ROM+src+2,0x258),x=>x.writeUInt32LE(0x80000000,src),
        x=>x.writeUInt32LE(values[0],src+4),x=>x.writeUInt16LE(0x3608,fn+0xac),
        x=>x.writeUInt32LE(0x04000000,pool)]){
        const bad=Buffer.from(b);m(bad);assert.equal(api.prepare(bad).plans.length,0);
    }
    const upload=0x800+0x130*id,draw=0xa80+0x40*id,map=0xc60+0x60*id,width=5+id,height=4+id;
    seq(draw,[0xb5f0,0x4657,0x464e,0x4645,0xb4e0,0xb081,0x4688,0x9909,0x9c0a,0x0600,0x0e05,0x0612,
        0x0e12,0x4692,0x061b,0x0e1f,0x0609,0x0e09,0x4689,0x0624,0x0e26]);
    seq(draw+116,[0x1c03,0x18a8,0x0040,0x1980,0x8821,0x8001,0x3402,0x1c50,0x0400,0x0c02,0x429a,0xdbf4]);
    seq(draw+240,[0xb001,0xbc38,0x4698,0x46a1,0x46aa,0xbcf0,0xbc01,0x4700]);
    seq(upload,[0,0x2000|width,0x9000,0x2000|height,0x9001,0x2001,0x2205,0x2305]);
    lit(upload,1,upload+32,ROM+map);bl(upload+16,draw);
    for(let i=0;i<width*height;i++)h(map+2*i,(i*147+23+id)|((i&3)<<10)|((i%8)<<12));
    const region=api.prepareTilemaps(b);
    assert.equal(region.sites.has(ROM+draw+124),true);
    assert.equal(region.maps.get(ROM+map).rows.length,width*height);
    for(const m of [x=>x.writeUInt16LE(0x2220,upload+12),x=>x.writeUInt16LE(0x7821,draw+124),
        x=>x.writeUInt32LE(ROM+map+1,upload+32),x=>x.writeUInt16LE(0x2000,upload+2)]){
        const bad=Buffer.from(b);m(bad);assert.equal(api.prepareTilemaps(bad).maps.size,0);
    }
    const writer=0xe30+id*0x50,blend=0xf70+id*0x44,blendPool=(blend+40)&~3,
        writerPool=(writer+50)&~3,lanes=0x1140+id*0x24;
    lit(blend,0,blendPool,ROM+lanes);
    seq(blend+2,[0x8841,0x8882,0x4311,0x88c0,0x4301,0x2282,0x0152,0x1c10,0x4301,0x2050]);
    bl(blend+22,writer);
    seq(writer,[0xb530,0x0600,0x0e04,0x0409,0x0c09,0x2c5f,0xd836]);
    lit(writer+14,0,writerPool,0x03000000);seq(writer+16,[0x1820,0x8001]);
    lit(writer+20,0,writerPool+4,0x04000006);seq(writer+22,[0x8801,0x20ff,0x4008,0x38a1]);
    seq(lanes,[0x0100,0x0200,0x0400,0x0800]);
    const maskSites=rom=>api.prepare(rom).sites;
    for(const [i,off] of [2,4,8].entries())assert.match(maskSites(b).get(ROM+blend+off),new RegExp("0x"+(0x200<<i).toString(16)));
    for(const edit of [x=>x.writeUInt16LE(0x0401,lanes+4),x=>x.writeUInt16LE(0x6050,blend+20),
        x=>x.writeUInt32LE(0x04000008,writerPool+4),x=>x.writeUInt16LE(0x4341,blend+6)]){
        const bad=Buffer.from(b);edit(bad);assert.equal(maskSites(bad).has(ROM+blend+2),false);
    }
    fs.writeFileSync(`${dir}/bg-layers-${id}.gba`,b);
    fs.writeFileSync(`${dir}/bg-layers-${id}.expect`,[dst,ROM+src,ROM+map,width*height,id,...values].join(" ")+"\n");
}
console.log("PASS two BG layer schemas, bounded 16-bit maps and 22 rejecting mutations");
