"use strict";
const fs=require("node:fs"),assert=require("node:assert/strict"),players=require("../audio-player-descriptors"),
    api=require("../song-catalog");
const dir=process.argv[2],ROM=0x08000000;
for(const [id,wrapper,driver,dst] of [[0,0xb00,0xe00,0x1500],[1,0xc40,0xf00,0x1780]]){
    const b=Buffer.alloc(0x2400);fs.readFileSync(`${dir}/audio-player-${id}.gba`).copy(b);
    const w=(p,v)=>b.writeUInt32LE(v>>>0,p),h=(p,v)=>b.writeUInt16LE(v,p);
    const seq=(p,a)=>a.forEach((v,i)=>h(p+2*i,v));
    const branch=(p,d)=>h(p,0xe000|(((d-p-4)>>1)&2047));
    const bl=(p,d)=>{const x=d-p-4;h(p,0xf000|((x>>12)&2047));h(p+2,0xf800|((x>>1)&2047));};
    const lit=(p,r,a,v)=>{h(p,0x4800|(r<<8)|((a-((p+4)&~3))/4));w(a,v);};
    const ps=players.prepare(b).plans[0],book=ps.base-ROM+12*ps.rows.length,
        descriptors=[],prefix=[0xb500,0x0400,0,0,0x0b40,0x1840,0x8883,0x0059,0x18c9,0x0089,0x1889];
    w(0x200,0xe59f7000);w(0x204,0xe12fff17);w(0x208,ROM+0xa01);
    bl(0xa00,wrapper);h(0xa04,0x2775);h(0xa06,0xe7fe);
    seq(wrapper,prefix);lit(wrapper+4,2,wrapper+0x50,ps.base);lit(wrapper+6,1,wrapper+0x54,ROM+book);
    if(!id){
        seq(wrapper+22,[0x680a,0x6801,0x1c10,0,0,0xbc01,0x4700]);bl(wrapper+28,driver);
    }else{
        seq(wrapper+22,[0x6809,0x680b,0x6802,0x4293,0xd009,0x1c08,0x1c11,0,0,0xbc01,0x4700]);
        bl(wrapper+36,driver);
    }
    const magic=0x38c47aa1;
    seq(driver,[0xb5f0,0x4647,0xb480,0x1c05,0x1c0f,0x6b69,0,0x4281,0xd161,0x7ae8,0x78ba,0x2100,0]);
    lit(driver+12,0,driver+0x110,magic);branch(driver+24,driver+0x4e);
    seq(driver+0x38,[0x78b8,0x1c02,0x7a68,0x4290,0xd849]);
    seq(driver+0x4e,[0x6878,0x6328,0x726a,0x60e9,0x2600,0]);
    branch(driver+0x58,driver+0x66);
    seq(driver+0x66,[0x6aec,0x7839,0x428e,0xda19,0]);
    branch(driver+0x6e,driver+0x86);
    seq(driver+0x86,[0x00b1,0x1c38,0x3008,0x1840,0x6800,0x6420,0x3601,0x3450,0x7838,
        0x4286,0xd3f4,0]);
    branch(driver+0x9c,driver+0xc2);branch(driver+0xa2,driver+0xc2);
    seq(driver+0xc2,[0x2080,0x78f9,0x4008,0x2800,0xd002,0x78f8,0,0,0xbc08,0x4698,0xbcf0,0xbc01,0x4700]);
    bl(driver+0xce,driver+0x136);h(driver+0x136,0x4770);
    for(let i=0;i<3+id;i++){
        const slot=i%ps.rows.length,index=ps.rows[slot],count=i%3===0?0:index.number,head=dst+i*0x60,
            voice=dst+0x400+i*16,reverb=i%2?0xa1:0,prio=20+i;
        w(book+i*8,ROM+head);w(book+i*8+4,slot*0x10001);
        w(head,count|(prio<<16)|(reverb<<24));w(head+4,ROM+voice);w(voice,0x3c01);w(voice+4,0x00000f00);
        const streams=[];
        for(let j=0;j<count;j++){const addr=head+0x34+2*j;h(addr,0xb1);w(head+8+4*j,ROM+addr);streams.push(ROM+addr);}
        descriptors.push([index.player,index.track,prio,ROM+voice,count,...streams]);
    }
    const result=api.prepare(b,[ps]);
    assert.equal(result.plans.length,1);assert.equal(result.plans[0].rows.length,descriptors.length);
    assert.equal(result.sites.size,11);
    for(const m of [
        x=>x.writeUInt32LE(ROM+book+8,wrapper+0x54),x=>x.writeUInt32LE(2,book+4),
        x=>x.writeUInt32LE(2,book),x=>x.writeUInt8(17,dst),x=>x.writeUInt32LE(0x04000100,dst+4),
        x=>x.writeUInt16LE(0x6879,driver+0x4e),x=>x.writeUInt16LE(0x78fa,driver+0xc4)
    ]){const bad=Buffer.from(b);m(bad);assert.equal(api.prepare(bad,[ps]).plans.length,0);}
    fs.writeFileSync(`${dir}/song-catalog-${id}.gba`,b);
    fs.writeFileSync(`${dir}/song-catalog-${id}.expect`,[magic,ROM+book,...descriptors.flat()].join(" ")+"\n");
}
console.log("PASS two linked song catalog/player geometries and 14 mutations");
