"use strict";
const fs=require("node:fs"),assert=require("node:assert/strict"),api=require("../frame-skin-catalog"),ROM=0x08000000;
const dir=process.argv[2];
for(const [id,start,getter,pal,tile,table,pixels,palettes] of [
    [0,0x250,0x380,0x4c0,0x580,0x780,0xe00,0x1900],
    [1,0x2a0,0x448,0x520,0x600,0x830,0xd00,0x16a0]
]){
    const b=Buffer.alloc(0x2000),h=(p,v)=>b.writeUInt16LE(v,p),w=(p,v)=>b.writeUInt32LE(v>>>0,p),
        seq=(p,ops)=>ops.forEach((x,j)=>h(p+2*j,x));
    const bl=(p,d)=>{const x=d-p-4;seq(p,[0xf000|((x>>12)&2047),0xf800|(x>>1&2047)]);};
    const lit=(p,r,a,v)=>{h(p,0x4800|(r<<8)|((a-((p+4)&~3))/4));w(a,v);};
    const a=start+12,ret=a+34,count=4+id,store=0x02001100+id*0x100,first=0x08000000+pixels;
    w(0,0xea00007e);b[0xb2]=0x96;
    w(0x200,0xe59f7000);w(0x204,0xe12fff17);w(0x208,ROM+start+1);
    seq(start,[0,0x6828,0x7d00,0x08c0,0,0,0x6801,0x2290,0x0052,0,0x1c20,0,0,0x6828,0x7d00,0x08c0,
        0,0,0x6840,0x2120,0x2220,0,0]);
    lit(start,5,start+0x70,store);lit(a+6,3,start+0x74,0x1b1);
    bl(a-4,getter);bl(a+10,tile);bl(a+20,getter);bl(a+30,pal);seq(ret,[0x277b,0xe7fe]);
    seq(getter,[0xb500,0x0600,0x0e00,0x2813,0xd806,0x00c0,0,0x1840,0xe003,0,0,0,0,0xbc02,0x4708]);
    lit(getter+12,1,getter+20,ROM+table);lit(getter+24,0,getter+32,ROM+table);
    seq(pal,[0xb570,0x1c06,0x1c0c,0x1c15,0x0424,0x042d,0x0be4,0,0x6006,0xbc70,0xbc01,0x4700]);
    lit(pal+14,0,pal+0x30,store+4);
    seq(tile,[0xb5f0,0x4647,0xb480,0xb081,0x1c0f,0x0600,0x0e05,0x0412,0x0c12,0x4690,
        0xb001,0xbc08,0x4698,0xbcf0,0xbc01,0x4700]);
    const want=[];let tiles=first;
    for(let j=0;j<count;j++){
        const palette=ROM+palettes+32*j;
        w(table+8*j,tiles);w(table+8*j+4,palette);
        for(let k=0;k<16;k++)h(palettes+32*j+2*k,(j*106+33*k)&32767);
        want.push(tiles,palette);tiles+=j%2?320:288;
    }
    const queue=0x1d40;
    seq(queue,[0x4653,0x18e8,0x6802,0x890c,0xa901,0x42b4,0xd80d,0x4640,0x300c,0x1828,0x6800,0x8008,
        0x6039,0x607a,0x0860,0x2181,0x0609,0x4308,0x60b8,0x68b8,0xe01e]);
    for(let j=0;j<288;j++)b[pixels+j]=(j*37+j*j+id)&255;
    const alt=start+0xa0;
    seq(alt,[0,0x00e4,0x1961,0x6809,0x2290,0x0052,0x1c33,0,0,0x3504,0x1964,0x6820,0x4641,0x2220,0,0]);
    lit(alt,5,alt+0x30,ROM+table);bl(alt+14,tile);bl(alt+28,pal);
    const direct=0x700+id*0x40,strip=0x1820+id*0xc0,bytes=128+32*id;
    lit(direct,1,direct+0x18,ROM+strip);
    seq(direct+2,[0x2200|(bytes/4),0x0092,0x1c23]);bl(direct+8,tile);
    for(let j=0;j<bytes;j++)b[strip+j]=(j*11+j*j*2+25)&255;
    const found=api.prepare(b);
    assert.equal(found.dma.size,1);
    assert.equal(found.plans[0].rawAssets.get((ROM+strip)+":"+bytes)?.pixels.length,2*bytes);
    const misc=Buffer.from(b);misc.writeUInt16LE(0x08d2,direct+4);
    assert.equal(api.prepare(misc).plans[0].rawAssets.size,0);
    const wrongStore=Buffer.from(b);wrongStore.writeUInt16LE(0x6070,queue+26);
    assert.equal(api.prepare(wrongStore).dma.size,0);assert.equal(found.plans[0].rows.length,count);assert.equal(found.sites.size,4);
    assert.equal(found.sources.length,count);
    for(const m of [
        x=>x.writeUInt16LE(0x2291,a+2),x=>x.writeUInt16LE(0x2121,a+26),
        x=>x.writeUInt32LE(ROM+table+8,getter+32),
        x=>x.writeUInt16LE(0x8001,palettes+32),x=>x.writeUInt32LE(ROM+0x431,table+12)
    ]){const bad=Buffer.from(b);m(bad);assert.equal(api.prepare(bad).plans.length,0);}
    fs.writeFileSync(`${dir}/frame-skin-${id}.gba`,b);
    fs.writeFileSync(`${dir}/frame-skin-${id}.expect`,[ROM+table,store,count,...want,ROM+strip,bytes].join(" ")+"\n");
}
console.log("PASS two geometry-checked window skins and 10 mutations");
