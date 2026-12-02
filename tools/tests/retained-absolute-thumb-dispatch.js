"use strict";
const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict");
const api=require("../local-thumb-dispatch"),ROM=0x08000000,dir=process.argv[2];
for(let i=0;i<2;i++){
    const rom=Buffer.alloc(0x1200),p=0x200+i*0x80,pool=p+0x84,table=0xa00+i*0x40,
        choice=p+0x12,join=p+0x24,fall=p+0x34,upper=p+0x50,high=8+i;
    const h=(q,v)=>rom.writeUInt16LE(v,q),w=(q,v)=>rom.writeUInt32LE(v,q),br=(q,d)=>h(q,0xe000|((d-q-4)>>1&2047));
    const prod=p-38;
    h(prod,0x4b00|((pool-((prod+4)&~3))>>2));h(prod+2,0x4698|(high&7));w(pool,ROM+table);
    [0x2a03,0xd900,0,0x4600|high<<3,0x0091,0x5841,0x468f].forEach((v,j)=>h(p-10+2*j,v));
    br(p-6,fall);
    [choice,fall,upper,upper].forEach((q,j)=>w(table+4*j,ROM+q));
    for(const [q,v] of [[choice,0x2001],[fall,0x2002],[upper,0x2003]]){h(q,v);br(q+2,join);}
    h(join,0x4770);
    const inspect=b=>api.inspect(b,p),plan=inspect(rom);
    assert.deepEqual(plan.targets,[choice,fall,upper,upper].map(q=>ROM+q));
    assert.equal(plan.highBaseReg,high);
    for(const [q,v] of [[prod+2,0x469a],[p-8,0xd901],[p+2,0x4708],[upper+2,0x4770]]){
        const bad=Buffer.from(rom);bad.writeUInt16LE(v,q);assert.equal(inspect(bad),null);
    }
    for(const value of [ROM+choice+1,ROM+p,0x02002000]){
        const bad=Buffer.from(rom);bad.writeUInt32LE(value,table+4);assert.equal(inspect(bad),null);
    }
    const next=Buffer.from(rom);next.writeUInt32LE(0xdeadbeef,table+16);assert.deepEqual(inspect(next),plan);
    if(!dir)continue;
    const target=path.join(dir,String(i));fs.mkdirSync(target,{recursive:true});api.emit(target,[plan]);
    fs.writeFileSync(path.join(target,"RetainedProbe.java"),`
package com.gba2apk.game;
class Game {int[] R=new int[16];int actual;int rw(int p){actual=p;return -1;} }
class RetainedProbe { static void yes(boolean ok){if(!ok)throw new AssertionError();}
 public static void main(String...args){Game g=new Game();int[] r=g.R;int table=${ROM+table};
  r[0]=r[${high}]=table;
  for(int i=0;i<4;i++){r[2]=i;r[1]=i*4;NativeLocalThumbDispatch.B0.target0(g);
   yes(r[1]==new int[]{${plan.targets.join(",")}}[i]&&g.actual==0);}
  r[2]=3;r[1]=4;NativeLocalThumbDispatch.B0.target0(g);yes(r[1]==-1&&g.actual==table+4);
  r[2]=4;r[1]=16;NativeLocalThumbDispatch.B0.target0(g);yes(r[1]==-1&&g.actual==table+16);
  r[2]=1;r[1]=4;r[${high}]+=4;NativeLocalThumbDispatch.B0.target0(g);yes(r[1]==-1&&g.actual==table+4);
 }}
`);
}
console.log("PASS relocated retained-base Thumb switches with reconvergence and closed offsets");
