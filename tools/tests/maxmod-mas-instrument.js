"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),ROM=0x08000000;
const directory=require("../maxmod-mas-directory"),api=require("../maxmod-mas-instrument"),outDir=process.argv[2];
const caller=[
    0xe1d030d9,0xe3530000,0xe5d52016,0xaa000006,0xe3540000,0x11d030b8,0x15c43015,0xe5c52007,
    0xe5d50007,0xe8bd4070,0xe12fff1e,0xe1d030b8,0xe1a03883,0xe1a038a3,0xe0800082,0xe19030b3,
    0xe3540000,0xe5c53007,0x11a03423,0x15c43015
];
for(const [instrumentFn,bankStart,dest,body] of [[0x200,0x360,0x03001000,0x580],[0x3a0,0x1b0,0x03000030,0x620]]){
    const b=Buffer.alloc(0xb00),h=(p,v)=>b.writeUInt16LE(v,p),w=(p,v)=>b.writeUInt32LE(v>>>0,p);
    [0x4b04,0x469c,0x6883,0x4461,0x0089,0x6940,0x58cb,0x18c0,0x4770,0x46c0].forEach((v,i)=>h(instrumentFn+2*i,v));
    w(instrumentFn+20,0x3fffffff);
    const enter=0x20,veneer=0xb0,ret=dest+enter+4;
    w(bankStart+enter,0xeb000000|((veneer-enter-8)/4));
    caller.forEach((v,i)=>w(bankStart+enter+4+4*i,v));
    w(bankStart+veneer,0xe59fc000);w(bankStart+veneer+4,0xe12fff1c);w(bankStart+veneer+8,ROM+instrumentFn+1);
    const instructions=[enter,...caller.map((_,i)=>enter+4+4*i),veneer,veneer+4]
        .map(offset=>({offset,width:4,thumb:false}));
    const bank={source:ROM+bankStart,dest,bytes:0xc0,instructions};
    const compact=304,mapped=316,mapOffset=24,sm=mapped+mapOffset+240;
    b.set([1,2,2,1],body);
    [compact,mapped,sm,sm+12,sm+24].forEach((v,i)=>w(body+276+4*i,v));
    h(body+compact+8,0x8002);
    b[body+mapped+5]=1;b[body+mapped+12]=12;b[body+mapped+17]=1; // one-node volume envelope
    h(body+mapped+8,mapOffset);
    for(let i=0;i<120;i++)h(body+mapped+mapOffset+2*i,((i&1)+1)*256+119-i);
    const owner={bankSlot:0x03002100,bankCountSlot:0x03002108,bankAddress:ROM+0xe8,moduleCount:1,
        modules:[{address:ROM+body,bytes:0x300}]};
    const prepare=(image,banks=[bank])=>api.prepare(image,directory.prepare(image,[owner]),banks);
    const p=prepare(b);
    assert.equal(p.sites.size,4);
    const a=ROM+body+compact,m=ROM+body+mapped;
    assert.deepEqual(p.records.get(a),{index:0,kind:"single",sample:2});
    assert.deepEqual(p.records.get(m).lanes[119],{note:0,sample:2});
    const keys=[4,0x18,0x30,0x40].map(d=>[bank.source,bank.dest,enter+d].join(":"));
    assert(keys.every(k=>p.sites.has(k)));
    for(const [at,v] of [[bankStart+veneer+8,ROM+instrumentFn],[bankStart+enter+4,0xe1d030d8],
        [bankStart+enter+0x40,0xe19030b2]]){
        const bad=Buffer.from(b);bad.writeUInt32LE(v,at);assert.equal(prepare(bad).sites.size,0);
    }
    assert.equal(prepare(b,[{...bank,source:bank.source+4}]).sites.size,0);
    for(const [off,v] of [[mapped+8,12],[mapped+10,1],[mapped+12,16],[mapped+mapOffset+238,0x0380]]){
        const bad=Buffer.from(b);bad.writeUInt16LE(v,body+off);
        const narrow=prepare(bad);assert.equal(narrow.records.has(m),false);
        assert.equal(narrow.sites.has(keys[3]),false);
    }
    if(!outDir||instrumentFn!==0x200)continue;
    api.emit(outDir,p);
    fs.writeFileSync(path.join(outDir,"MaxmodInstrumentProbe.java"),`
package com.gba2apk.game;
class Program {static boolean NO_CARTRIDGE=true;}
class Game { int[] R=new int[16]; int count=1;
 int rw(int a){return a==${owner.bankSlot}?${owner.bankAddress}:a==${owner.bankCountSlot}?count:0;}}
class MaxmodInstrumentProbe {
 static void eq(int a,int b){if(a!=b)throw new AssertionError(a+" != "+b);}
 public static void main(String[] args){
  Game g=new Game(); int compact=${a},mapped=${m},ret=${ret};g.R[14]=ret;
  eq(NativeMaxmodInstrument.selector(g,compact,0,ret,0),0x8002);
  eq((byte)(NativeMaxmodInstrument.selector(g,compact,0,ret,0)>>>8),-128);
  eq(NativeMaxmodInstrument.selector(g,compact,0,ret,2),-1);
  eq(NativeMaxmodInstrument.selector(g,mapped,4,ret,2),24);
  eq(NativeMaxmodInstrument.selector(g,mapped,4,ret,1),-1);
  eq(NativeMaxmodInstrument.selector(g,compact,4,ret,0),-1);
  eq(NativeMaxmodInstrument.selector(g,compact+1,0,ret,0),-1);
  for(int note=0;note<120;note++)eq(NativeMaxmodInstrument.notePair(g,mapped+2*note,4,note,24,ret),
    ((note&1)+1)*256+119-note);
  eq(NativeMaxmodInstrument.notePair(g,mapped-2,4,-1,24,ret),-1);
  eq(NativeMaxmodInstrument.notePair(g,mapped+240,4,120,24,ret),-1);
  eq(NativeMaxmodInstrument.notePair(g,mapped+2,4,0,24,ret),-1);
  eq(NativeMaxmodInstrument.notePair(g,mapped,4,0,28,ret),-1);
  eq(NativeMaxmodInstrument.notePair(g,mapped,0,0,24,ret),-1);
  g.R[14]+=4;eq(NativeMaxmodInstrument.selector(g,compact,0,ret,0),-1);g.R[14]=ret;
  g.count=2;eq(NativeMaxmodInstrument.selector(g,compact,0,ret,0),-1);
  System.out.println("PASS JVM compact/sample and mapped/note operands with rejection outside owner/slot");
 }
}
`);
}
console.log("PASS Maxmod compact and mapped descriptors, copied caller/veneer and negative note cursors");
