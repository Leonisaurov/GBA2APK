"use strict";
const assert=require('node:assert/strict'),{encounterReaders}=require('../world-layout');
const ROM=0x08000000;
for(const [f,table,info,slots] of [[0x264,0x850,0x930,0x9a0],[0x320,0x8c0,0xad0,0xb30]]){
    const rom=Buffer.alloc(0xe00),h=(p,v)=>rom.writeUInt16LE(v,p),w=(p,v)=>rom.writeUInt32LE(v>>>0,p);
    const seq=(p,a)=>a.forEach((v,i)=>h(p+2*i,v));
    const bl=(p,t)=>{const d=t-p-4;seq(p,[0xf000|((d>>12)&2047),0xf800|((d>>1)&2047)]);};
    const l=(p,r,a,v)=>{h(p,0x4800|(r<<8)|((a-((p+4)&~3))/4));w(a,v);};
    const b=(p,t)=>h(p,0xe000|(((t-p-4)>>1)&2047));
    const sampler=0x180,lookup=0x1a0,water=0x480,land=0x520;
    h(sampler,0x4770);h(lookup,0x4770);
    function pick(fn,count){
        seq(fn,[0xb500,0,0,0x0400,0x0c00,0x2164,0,0,0x0600,0x0e01]);
        bl(fn+2,sampler);bl(fn+12,sampler);
        const ret=fn+20+8*(count-1)+2;
        for(let i=0;i<count-1;i++){
            const p=fn+20+8*i;
            seq(p,[0x2900|i,0xd101,0x2000|i]);b(p+6,ret);
        }
        seq(ret-2,[0x2000|(count-1),0xbc02,0x4708]);
    }
    pick(water,5);pick(land,12);
    seq(f,[0xb570,0x1c06,0x2000,0x7030]);bl(f+8,lookup);
    seq(f+12,[0x0400,0x0c03,0,0x4283,0xd00d,0,0x0099,0x18c9,0x0089,0x1d10,0x1808,0x6805,0x3208,0x1889,0x680c,
        0x2d00,0xd108,0x2c00,0xd109,0x2000,0xe027]);
    l(f+16,0,f+152,65535);l(f+22,2,f+156,ROM+table);
    seq(f+64,[0x2c00,0xd107,0xe018,0x2001,0x7030]);bl(f+74,water);seq(f+78,[0x0600,0x6861,0xe015]);
    seq(f+106,[0x2001,0x7030]);bl(f+110,water);seq(f+114,[0x0600,0x6861,0xe003]);bl(f+120,land);
    seq(f+124,[0x0600,0x6869,0x0d80,0x1840,0x8840,0xbc70,0xbc02,0x4708]);
    w(table,1);w(table+4,ROM+info);w(table+8,0);w(table+20,1);w(table+24,0);w(table+28,ROM+info+8);
    w(table+40,65535);
    w(info,13);w(info+4,ROM+slots);w(info+8,17);w(info+12,ROM+slots+64);
    for(const [start,n] of [[slots,12],[slots+64,5]])for(let i=0;i<n;i++){
        rom[start+i*4]=1+i;rom[start+i*4+1]=4+i;h(start+i*4+2,10+i);
    }
    const inspect=r=>encounterReaders(r,ROM+table,lookup,[1,1,65535]);
    const t=inspect(rom);
    assert.deepEqual(t.rows,[ROM+info,0,0,ROM+info+8]);
    assert.deepEqual(t.consumers,[f]);
    assert.equal(t.species.size,17);
    assert.equal(t.species.has(ROM+slots),false);
    assert.equal(t.species.has(ROM+slots+4*12+2),false);
    for(const edit of [
        x=>x.writeUInt16LE(0x8848,f+132),x=>x.writeUInt16LE(0x680d,f+40),
        x=>x.writeUInt16LE(0x20ff,land+24),x=>x.writeUInt32LE(0x100,info),
        x=>x.writeUInt32LE(ROM+table+4,info+4),x=>x.writeUInt16LE(0,slots+2),
        x=>x.writeUInt32LE(ROM+slots+4,table+4),
    ]){const bad=Buffer.from(rom);edit(bad);assert.equal(inspect(bad),null);}
}
console.log('PASS two map encounter readers, exact land/water arities, duplicate physical keys and 14 negatives');
