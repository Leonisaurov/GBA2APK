"use strict";
const fs=require("node:fs"),assert=require("node:assert/strict"),oam=require("../oam-template"),api=require("../sprite-reset-template");
const dir=process.argv[2],ROM=0x08000000;
for(const [id,entry,reset,init,cp,src] of [[0,0x28c,0x5d0,0x620,0x780,0x8c0],[1,0x2ac,0x610,0x660,0x7d0,0x950]]){
    const b=Buffer.from(fs.readFileSync(`${dir}/oam-template-${id}.gba`)),w=(p,v)=>b.writeUInt32LE(v>>>0,p),h=(p,v)=>b.writeUInt16LE(v,p);
    const ops=(p,words)=>words.forEach((v,i)=>h(p+2*i,v));
    const bl=(p,to)=>{const x=to-p-4;h(p,0xf000|((x>>12)&2047));h(p+2,0xf800|((x>>1)&2047));};
    const lit=(p,r,at,v)=>{h(p,0x4800|(r<<8)|((at-((p+4)&~3))/4));w(at,v);};
    const oamAddress=id?0x740:0x700,base=0x02006000+id*0x2000,order=base+0x1300;
    const anim=src+0x60,aff=src+0x64,def=src+0x70,callback=src+0x90;
    w(0x208,ROM+entry+1);bl(entry,init);h(entry+4,0x275a);h(entry+6,0xe7fe);
    ops(reset,[0xb500,0,0x2244,0,0,0xbc01,0x4700]);lit(reset+2,1,reset+0x20,ROM+src);bl(reset+6,cp);
    ops(init,[0xb530,0x2400,0x0120,0x1900,0x0080,0,0x1940,0,0,0,0x1820,
        0x7004,0x1c60,0x0600,0x0e04,0x2c3f,0xd9f0,0x0120,0x1900,0x0080,0x1940,0,0,0xbc30,0xbc01,0x4700]);
    lit(init+10,5,init+0x40,base);lit(init+18,0,init+0x44,order);bl(init+14,reset);bl(init+42,reset);
    ops(cp,[0xb530,0x1c05,0x1c2c,0x1c0b,0x2a0f,0xd919,0x1c18,0x4328,0x2103,0x4008,0x2800,0xd113,0x1c29,
        0xcb01,0xc101,0xcb01,0xc101,0xcb01,0xc101,0xcb01,0xc101,0x3a10,0x2a0f,0xd8f4,0x2a03,0xd904,0xcb01,0xc101,
        0x3a04,0x2a03,0xd8fa,0x1c0c,0x3a01,0x2001,0x4240,0x4282,0xd007,0x1c01,0x7818,0x7020,0x3301,0x3401,
        0x3a01,0x428a,0xd1f8,0x1c28,0xbd30]);
    const attr=b.readUInt32LE(oamAddress),aux=b.readUInt32LE(oamAddress+4);
    [attr,aux,ROM+anim,0,ROM+aff,ROM+def,0,ROM+callback+1,((attr>>>16)&511)|((attr&255)<<16),
        0,0,0,0,0,0,0,0xff000000].forEach((v,i)=>w(src+4*i,v));
    w(anim,ROM+src+0x48);w(aff,ROM+src+0x50);w(src+0x48,65535);w(src+0x50,32767);w(src+0x54,0);
    [0xffff0000,ROM+oamAddress,ROM+anim,0,ROM+aff,ROM+callback+1].forEach((v,i)=>w(def+4*i,v));h(callback,0x4770);
    const verify=x=>api.prepare(x,oam.prepare(x).plans).plans.length;
    assert.equal(verify(b),1);
    for(const m of [
        x=>x.writeUInt16LE(0x2240,reset+4),x=>x.writeUInt16LE(0xcb02,cp+26),x=>x.writeUInt16LE(0x2c1f,init+30),
        x=>x.writeUInt32LE(ROM+callback,def+20),x=>x.writeUInt32LE(0x123,src+52),x=>x.writeUInt16LE(0x4730,callback),
        x=>x.writeUInt32LE(ROM+src+4,def+4),x=>x.writeUInt32LE(0xfffe,src+0x48)]){
        const bad=Buffer.from(b);m(bad);assert.equal(verify(bad),0);
    }
    fs.writeFileSync(`${dir}/sprite-reset-${id}.gba`,b);
    fs.writeFileSync(`${dir}/sprite-reset-${id}.expect`,[base,order,ROM+src,...Array.from({length:17},(_,i)=>b.readInt32LE(src+4*i))].join(" ")+"\n");
}
console.log("PASS two recovered sprite templates with independent animation and OAM classification");
