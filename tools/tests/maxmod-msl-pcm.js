"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),ROM=0x08000000,out=process.argv[2],
    api=require("../maxmod-msl-pcm");
const fetch=[
    0xe92d1810,0xe3530000,0x0a00004c,0xe3590d5e,0xaa000031,0xe92d1ff8,0xe59f06d8,0xe08aa627,0xe3caa003,
    0xe2811901,0xe251190a,0x3a00000b,0xe8ba4bfc,0xe8a04bfc,0xe251190a,0x3a000007,0xe8ba4bfc,
    0xe8a04bfc,0xe251190a,0x3a000003,0xe8ba4bfc,0xe8a04bfc,0xe251190a,0x2afffff3,0xe2911801,
    0x4a00000b,0xe8ba00fc,0xe8a000fc,0xe2511906,0x3a000007,0xe8ba00fc,0xe8a000fc,0xe2511906,
    0x3a000003,0xe8ba00fc,0xe8a000fc,0xe2511906,0x2afffff3,0xe2911906,0x4a000007,0xe49a2004,
    0xe4802004,0xe2511901,0xda000003,0xe49a2004,0xe4802004,0xe2511901,0xcafffff7,0xe8bd1ff8,
    0xe1a00627,0xe92d0401,0xe1c77600,0xe2000003,0xe59fa5fc,0xe08aa000,0xe3180003,0x0a00000a,
];
const single=[0x2ec,0x508,0x510,0x52c,0x534,0x554,0x55c,0x578,0x580,0x5b8,0x5c0,0x5dc,0x5e4,
    0x600,0x608,0x64c,0x654,0x678,0x680,0x6a4,0x6ac,0x6d8,0x6e0,0x704,0x70c,0x74c,0x77c];
for(const [source,entry,dest,start,scratch] of [[0x280,0x20,0x03001000,0x1900,0x03007000],
    [0x1100,0x34,0x03000100,0xb00,0x03007600]]){
    const rom=Buffer.alloc(0x2400),w=(p,v)=>rom.writeUInt32LE(v>>>0,p),h=(p,v)=>rom.writeUInt16LE(v,p);
    const instructions=[];
    const seq=(p,ops)=>ops.forEach((v,i)=>{
        w(source+entry+p+4*i,v);instructions.push({offset:entry+p+4*i,thumb:false,width:4});
    });
    seq(0,[0xe3500000,0x012fff1e,0xe92d4ff0,0xe92d0001,0xe200a007,0xe1a021a0]);
    seq(0x70,[0xe3a0b000,0xe59ca000,0xe35a0000,0x4a0000cd,0xe59c900c,0xe3590000,0x0a0000ca]);
    seq(0xf0,[0xe51a000c,0xe0670600,0xe1510000,0x81a01000,0x8a000001]);
    seq(0x348,[0xe3590d5e,0xb8bd0401,0xb0877600,0xe8bd1810,0xe51a100c,0xe1a01601,0xe1510007,
        0xca000010,0xe51a1008,0xe3510000,0x4a000003,0xe0477601,0xe3540000,0xda00000a,0xeaffff53]);
    seq(0x208,fetch);
    const scratchRef=source+entry+0x220+8+0x6d8;
    w(scratchRef,scratch);
    for(let i=0;i<single.length;i++)seq(single[i],[i===0?0xe7da0627:0xe7dac627,0xe0877009]);
    const owner={bankAddress:ROM+start,bankBytes:0x200,bankSlot:0x03002000,bankCountSlot:0x03002008,moduleCount:1,
        sampleOffsets:[0x40,0x84]};
    h(start,2);h(start+2,1);
    for(const [i,x] of [0x40,0x84,0xe8].entries())w(start+12+4*i,x);
    for(const [i,x] of owner.sampleOffsets.entries()){
        const n=i===0?42:76,loop=i===0?0xffffffff:12,p=start+x,dat=p+20;
        w(p,n+16);rom[p+4]=1;rom[p+5]=24;w(p+8,n);w(p+12,loop);h(p+18,543+i);
        for(let j=0;j<n;j++)rom[dat+j]=i===0?j:80+j;
        for(let j=0;j<4;j++)rom[dat+n+j]=i===0?128:rom[dat+n-loop+j];
        if(i===0)rom.fill(0xba,dat+n+4,dat+n+6);
    }
    const fx=source===0x280?0x2000:0x1f00,fxRead=fx+156;
    const fxSeq=(p,ops)=>ops.forEach((op,i)=>h(p+2*i,op));
    const fxLit=(at,reg,pool,value)=>{
        h(at,0x4800|(reg<<8)|((pool-((at+4)&~3))/4));w(pool,value);
    };
    fxSeq(fx,[0x6803,0xb5f0,0x46d6,0x4646,0x464f,0x469a]);
    fxLit(fx+12,3,fx+0x130,owner.bankSlot+4);
    fxSeq(fx+14,[0x681b,0xb5c0,0x0006,0x2000,0x459a,0xd25c]);
    fxLit(fxRead-16,2,fx+0x134,owner.bankSlot);
    fxSeq(fxRead-14,[0x6814,0x4652,0x0412,0x0c12,0x3202,0x0092,0x18a2,0x6852,0x18a2,
        0x0014,0x3414,0x601c,0x88b4,0x8a52,0x4362,0x1212,0x60da,0x2200,0x605a]);
    const bank={source:ROM+source,dest,bytes:0xa00,instructions};
    const prep=(r,b=bank)=>api.prepare(r,[owner],[b]);
    seq(0x384,[0xe3a01102,0xe58c1000,0xe59fa124,0xe3a09000,0xe3a07000,
        0xe1b03004,0xda000002,0xe3a04000,0xe3a01000,0xeaffff96]);
    w(source+entry+0x4b8,dest+entry-4);w(source+entry-4,128);
    seq(-20,[0xe92d4001,0xebffffcf,0xe8bd4001,0xe12fff1e]);
    const endKey=d=>`${bank.source}:${bank.dest}:${entry+d}`;
    const endProof=prep(rom).sites;
    for(const d of [0x358,0x368]){
        assert.ok(endProof.get(endKey(d)).guard.includes("neutralEnd"));
        const other=Buffer.from(rom);
        other.writeUInt32LE(0xeb000001,source+entry-16); // branch whose shifted sign disagrees
        assert.ok(!prep(other).sites.get(endKey(d)).guard.includes("neutralEnd"));
    }
    const nzcv=x=>(x<0?8:0)|(x===0?4:0)|2; // exact ARM CMP x,0: no borrow, no overflow
    const tail=(length,loop)=>{
        // Registers differ only while R1 is dead into the next CMP.
        const lengthFlags=nzcv(length<<12),loopFlags=nzcv(loop|0);
        assert.ok(lengthFlags&8);assert.ok(loopFlags&8);
        return {lengthFlags,loopFlags,R1:0x80000000,R3:0,R4:0,R7:0,R9:0,
            stores:[[0,0x80000000],[4,0]],path:["CMP length","skip GT","CMP loop","take MI","reset","finish"]};
    };
    assert.deepEqual(tail(-1,-1),tail(0xebffffcf,0xe8bd4001));
    assert.notEqual(nzcv(0),nzcv(-1<<12));
    const key=`${bank.source}:${bank.dest}:${entry+0x2a8}`;
    assert.ok(prep(rom).sites.get(key).guard.includes("neutralWord"));
    for(const damage of [entry-4,entry+0x388,entry+0x3a8,entry+0x4b8]){
        const other=Buffer.from(rom);other[source+damage]^=1;
        const site=prep(other).sites.get(key);
        assert.ok(site&&!site.guard.includes("neutralWord"));
    }
    for(const off of [0x2b8,0x290,0x2ec])assert.ok(!prep(rom).sites.get(
        `${bank.source}:${bank.dest}:${entry+off}`).guard.includes("neutralWord"));
    const plan=prep(rom);
    assert.deepEqual([...plan.thumbSites.keys()],[ROM+fxRead,ROM+fxRead+12]);
    for(const at of [fx+12,fx+24,fx+0x134,fxRead,fxRead+12]){
        const bad=Buffer.from(rom);bad[at]^=1;assert.equal(prep(bad).thumbSites.size,0);
    }
    assert.equal(plan.sites.size,38);assert.equal(plan.samples.length,2);
    assert.deepEqual(plan.samples.map(q=>[q.length,q.loop]),[[42,-1],[76,12]]);
    assert.equal(plan.samples[0].wordExtent,48);
    const dirty=Buffer.from(rom);dirty[start+0x40+20+46]=0x7f;
    assert.equal(prep(dirty).samples[0].wordExtent,46); // don't accept unknown filler

    for(const offset of [source+entry+0xf0,source+entry+0x2ec,source+entry+0x238,start+0x40+5,
        start+0x84+12,start+0x84+20+76,start+0x84+16]){
        const bad=Buffer.from(rom);bad[offset]^=1;
        assert.equal(prep(bad).sites.size,0,offset.toString(16));
    }
    assert.equal(prep(rom,{...bank,source:bank.source+4}).sites.size,0);
    if(!out||source!==0x280)continue;
    api.emit(out,rom,plan);
    fs.writeFileSync(path.join(out,"MaxmodPcmProbe.java"),`
package com.gba2apk.game;
class Program {static boolean NO_CARTRIDGE=true;}
class Game {
 int CPSR=0x9f,requestId=1,own=${plan.samples[0].address},base=own,phase=0,resetRate=0,chn=0x03002600,saved=chn,count=2;
 int rw(int a){
  switch(a){
  case ${owner.bankSlot}:return ${owner.bankAddress};
  case ${owner.bankCountSlot}:return 1;
  case ${owner.bankSlot+4}:return count;
  case 0x03002500:return requestId;
  case 0x03002600:return own;
  case 0x03002708:return chn;
  case 0x03002710:return phase;
  case 0x03002718:return resetRate;
  case 0x0300271c:return base;
  case 0x03002724:return saved;
  default:throw new AssertionError(Integer.toHexString(a));}}
}
class MaxmodPcmProbe {
 static void eq(int a,int b){if(a!=b)throw new AssertionError(a+" != "+b);}
 public static void main(String[] args){
  Game g=new Game(); final int first=${plan.samples[0].address},second=${plan.samples[1].address},
    scratch=${scratch},ch=g.chn,sp=0x03002700;
  eq(NativeMaxmodPcm.headerIndex(g,first,ch),0);
  eq(NativeMaxmodPcm.headerIndex(g,second,ch),-1);
  eq(NativeMaxmodPcm.length(0),42);eq(NativeMaxmodPcm.loop(0),-1);
  eq(NativeMaxmodPcm.length(1),76);eq(NativeMaxmodPcm.loop(1),12);
  for(int i=0;i<42;i++)eq(NativeMaxmodPcm.read(0,i),i);
  for(int i=42;i<46;i++)eq(NativeMaxmodPcm.read(0,i),128);
  for(int i=0;i<76;i++)eq(NativeMaxmodPcm.read(1,i),80+i);
  for(int i=76;i<80;i++)eq(NativeMaxmodPcm.read(1,i),144+i-76);
  eq(NativeMaxmodPcm.word(0,first),0x03020100);
  eq(NativeMaxmodPcm.word(0,first+44),0xbaba8080);
  eq(NativeMaxmodPcm.fetchIndex(g,first+40,ch,sp,scratch+40,scratch,8),-1); // no widened multiword carry

  eq(NativeMaxmodPcm.fetchIndex(g,first,ch,sp,scratch,scratch,40),0);
  eq(NativeMaxmodPcm.fetchIndex(g,first+40,ch,sp,scratch+40,scratch,4),0);
  eq(NativeMaxmodPcm.fetchIndex(g,first+44,ch,sp,scratch+44,scratch,4),0);
  eq(NativeMaxmodPcm.fetchIndex(g,first+48,ch,sp,scratch+48,scratch,4),-1);
  eq(NativeMaxmodPcm.fetchIndex(g,first+40,ch,sp,scratch+40,scratch,24),-1);
  eq(NativeMaxmodPcm.fetchIndex(g,second,ch,sp,scratch+(second-first),scratch,4),-1);
  eq(NativeMaxmodPcm.fetchIndex(g,first,ch,sp,0x040000d4,scratch,40),-1);
  eq(NativeMaxmodPcm.fetchIndex(g,first,ch,sp,scratch+4,scratch,40),-1);
  g.phase=1<<12;eq(NativeMaxmodPcm.fetchIndex(g,first,ch,sp,scratch,scratch,40),0);
  g.phase=8<<12;eq(NativeMaxmodPcm.fetchIndex(g,first,ch,sp,scratch,scratch,40),-1);
  g.phase=0;g.saved=ch+4;eq(NativeMaxmodPcm.fetchIndex(g,first,ch,sp,scratch,scratch,40),-1);g.saved=ch;
  eq(NativeMaxmodPcm.directIndex(g,first,sp,45,6016),0);
  eq(NativeMaxmodPcm.directIndex(g,first,sp,46,6016),-1);
  eq(NativeMaxmodPcm.directIndex(g,first,sp,4,6015),-1);
  eq(NativeMaxmodPcm.effectId(g,0x03002500,1),1);
  eq(NativeMaxmodPcm.effectOffset(1),0x84);eq(NativeMaxmodPcm.effectRate(1),544);
  eq(NativeMaxmodPcm.effectId(g,0x03002500,0),-1);
  eq(NativeMaxmodPcm.effectId(g,0x03002500,2),-1);
  eq(NativeMaxmodPcm.effectId(g,0x03002501,1),-1);
  g.count=1;eq(NativeMaxmodPcm.directIndex(g,first,sp,4,6016),-1);
  if(NativeMaxmodPcm.neutralEnd(g,ch))throw new AssertionError("live voice is not reset");
  g.own=0x80000000;g.base=${dest+entry-4};
  g.CPSR=0x1f;if(NativeMaxmodPcm.neutralEnd(g,ch))throw new AssertionError("interrupt visible temporary");g.CPSR=0x9f;
  if(!NativeMaxmodPcm.neutralEnd(g,ch)||NativeMaxmodPcm.neutralEnd(g,ch+1))throw new AssertionError("reset owner");
  if(!NativeMaxmodPcm.neutralWord(g,g.base,ch,sp))throw new AssertionError("owned neutral word");
  if(NativeMaxmodPcm.neutralWord(g,g.base+4,ch,sp))throw new AssertionError("neighbor not neutral");
  if(NativeMaxmodPcm.neutralWord(g,g.base,ch,sp+1))throw new AssertionError("misaligned stack");
  g.resetRate=1;if(NativeMaxmodPcm.neutralWord(g,g.base,ch,sp))throw new AssertionError("not reset");
  System.out.println("PASS represented PCM owns header, sample and padding; rejects another sample, bus/DMA, wrong route or bounds");
 }
}
`);
}
console.log("PASS 38 proved PCM header/fetch/direct sites, two relocated owner/scratch cases, malformed records and padding");
