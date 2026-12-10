"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const api=require("../maxmod-mas-directory"),ROM=0x08000000,dir=process.argv[2];
for(const [a,b,base] of [[0x120,0x178,0x218],[0x480,0x148,0x208]]){
    const rom=Buffer.alloc(0x800),h=(p,v)=>rom.writeUInt16LE(v,p),w=(p,v)=>rom.writeUInt32LE(v,p);
    for(const [start,name] of [[a,0x6883],[b,0x68c3]]){
        [0x4b04,0x469c,name,0x4461,0x0089,0x6940,0x58cb,0x18c0,0x4770,0x46c0]
            .forEach((v,i)=>h(start+2*i,v));
        w(start+20,0x3fffffff);
    }
    rom.set([1,3,2,2],base);
    const targets=[328,340,364,440,492,540,604];
    targets.forEach((p,i)=>w(base+276+4*i,p));
    const owner={bankSlot:0x03002100,bankCountSlot:0x03002108,
        bankAddress:ROM+0xd0,moduleCount:1,modules:[{address:ROM+base,bytes:0x300}]};
    const plan=api.prepare(rom,[owner]);
    assert.equal(plan.sites.size,2);
    assert.match(plan.sites.get(ROM+a+12).assignment,/\.instruments/);
    assert.match(plan.sites.get(ROM+b+12).assignment,/\.samples/);
    const expected={instruments:targets.slice(0,3),samples:targets.slice(3,5)};
    assert.deepEqual(plan.entries.get(ROM+base),expected);
    for(const [p,op] of [[a+4,0x6803],[a+10,0x6980],[a+12,0x58ca],[a+14,0x1880]]){
        const bad=Buffer.from(rom);bad.writeUInt16LE(op,p);
        assert.equal(api.prepare(bad,[owner]).sites.has(ROM+a+12),false);
    }
    for(const [i,p] of [[0,200],[1,333],[3,350],[4,0xffffffff],[5,0x1000],[6,492],[6,539],[6,540],[6,0x300],[6,0xffffffff]]){
        const bad=Buffer.from(rom);bad.writeUInt32LE(p,base+276+4*i);
        assert.equal(api.prepare(bad,[owner]).sites.size,0);
    }
    assert.equal(api.prepare(rom,[owner,{...owner,bankAddress:ROM+0xd4}]).sites.size,0);
    const flow=0x620+(a&16),flagSite=ROM+flow+28;
    [0x4bae,0x469a,0x2300,0x4652,0x7253,0x8153,0x8193,0x7a23,0x4680,0x4699,
        0x6927,0x075b,0xd50d,0x6972,0x7912,0x7833,0x78e5,0x0712].forEach((v,i)=>h(flow+2*i,v));
    rom[base+4]=0x15+(a&32);
    const typed=api.prepare(rom,[owner]);
    assert.equal(typed.sites.size,3);
    assert.match(typed.sites.get(flagSite).assignment,/\.flags/);
    for(const [off,op] of [[26,0x6932],[28,0x7892],[34,0x0752]]){
        const bad=Buffer.from(rom);bad.writeUInt16LE(op,flow+off);
        assert.equal(api.prepare(bad,[owner]).sites.has(flagSite),false);
    }
    const reserved=Buffer.from(rom);reserved[base+4]|=0x40;
    assert.equal(api.prepare(reserved,[owner]).flags.has(ROM+base),false);
    if(!dir||a!==0x120)continue;
    api.emit(dir,typed);
    const site=plan.sites.get(ROM+a+12),sample=plan.sites.get(ROM+b+12);
    const fn=s=>`if(${s.guard}){${s.assignment}}else{R[3]=g.rw(R[3]+R[1]);}`;
    fs.writeFileSync(path.join(dir,"MaxmodDirectoryProbe.java"),`
package com.gba2apk.game;
class Program {static boolean NO_CARTRIDGE=true;}
class Game {
 int[] R=new int[16]; int miss=0,body=${ROM+base},table=${ROM+base+276},bank=${owner.bankAddress},count=1;
 int rw(int p){switch(p){
 case ${owner.bankSlot}:return bank;
 case 0x03003014:return body;
 case 0x03003008:return table;
 case ${owner.bankCountSlot}:return count;
 default:miss=p;return -77;}}
}
class MaxmodDirectoryProbe {
 static void instrument(Game g){int[] R=g.R;${fn(site)}}
 static void sample(Game g){int[] R=g.R;${fn(sample)}}
 public static void main(String[] args){
   Game g=new Game(); int body=${ROM+base},ins=body+276,smp=ins+12;
   g.R[0]=body;
   for(int i=0;i<3;i++){g.R[1]=4*i;g.R[3]=ins;instrument(g);eq(g.R[3], new int[]{328,340,364}[i]);}
   for(int i=0;i<2;i++){g.R[1]=4*i;g.R[3]=smp;sample(g);eq(g.R[3],new int[]{440,492}[i]);}
   miss(g,ins,12);miss(g,ins,-4);miss(g,ins,1);miss(g,ins+4,0);miss(g,smp,0);
   g.R[0]+=4;miss(g,ins,4);g.R[0]=body;
   g.bank+=4;miss(g,ins,4);g.bank-=4;
   g.count=2;miss(g,ins,4);g.count=1;
   eq(NativeMaxmodDirectory.flags(g,0x03003000,body),0x35);
   eq(NativeMaxmodDirectory.flags(g,0x03003000,body+1),-1);
   eq(NativeMaxmodDirectory.flags(g,0x04000000,body),-1);
   g.table+=4;eq(NativeMaxmodDirectory.flags(g,0x03003000,body),-1);g.table-=4;
   Program.NO_CARTRIDGE=false;miss(g,ins,4);
   eq(NativeMaxmodDirectory.flags(g,0x03003000,body),-1);
   System.out.println("PASS JVM typed Maxmod directories with original address-preserving fallbacks");
 }
 static void miss(Game g,int base,int off){g.R[3]=base;g.R[1]=off;instrument(g);eq(g.R[3],-77);eq(g.miss,base+off);}
 static void eq(int x,int y){if(x!=y)throw new AssertionError(x+" != "+y);}
}
`);
}
console.log("PASS relocated Maxmod instruments/samples consumers, kind-separated bounds and malformed directories");
