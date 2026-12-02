"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const api=require("../local-thumb-dispatch"),ROM=0x08000000;
for(let i=0;i<2;i++){
    const b=Buffer.alloc(0x1600), p=0x280+i*0x80, a=p-52,table=0x1000+i*0x80,
        literal=p+0x350,offset=13+i,fall=p+0x4a0,raw=7-i;
    const h=(p,x)=>b.writeUInt16LE(x,p),w=(p,x)=>b.writeUInt32LE(x,p);
    h(a,0x4b00|((literal-((a+4)&~3))/4));h(a+2,0x9300|offset);w(literal,ROM+table);
    [0x2806|raw<<8,0xd900,0xe000|(((fall-p+2)>>1)&2047),0x9900|offset,0x0082|raw<<3,
        0x588a,0x4697].forEach((v,j)=>h(p-10+2*j,v));
    const targets=Array.from({length:7},(_,j)=>p+0x38+j*0x70);
    targets.forEach((x,j)=>{w(table+4*j,ROM+x);h(x,0x2020+j);});
    h(fall,0x4770);
    const plan=api.inspect(b,p);assert.equal(plan.stackOffset,offset*4);assert.equal(plan.selectorReg,raw);
    assert.deepEqual(plan.targets,targets.map(x=>ROM+x));assert.equal(plan.fallback,ROM+fall);
    for(const [at,bad] of [[p-8,0xd901],[p-6,0xe2a0],[a+2,0x930e^i],[p+2,0x4710],[targets[0],0xffff]]){
        const x=Buffer.from(b);x.writeUInt16LE(bad,at);assert.equal(api.inspect(x,p),null,at.toString(16));
    }
    for(const bad of [ROM+targets[0]+1,ROM+literal,0x02003000,ROM+p+0x540]){
        const x=Buffer.from(b);x.writeUInt32LE(bad,table+4);assert.equal(api.inspect(x,p),null);
    }
    const adjacent=Buffer.from(b);adjacent.writeUInt32LE(0xdeadbeef,table+28);
    assert.deepEqual(api.inspect(adjacent,p),plan);
    if(!process.argv[2])continue;
    const dir=path.join(process.argv[2],String(i));fs.mkdirSync(dir,{recursive:true});api.emit(dir,[plan]);
    fs.writeFileSync(path.join(dir,"StackSplitProbe.java"),`
package com.gba2apk.game;
class Game {int[] R=new int[16];int last;int publication=${ROM+table};
 int copyStackWord(int o){if(o!=${4*offset})throw new AssertionError();return publication;}
 int rw(int p){last=p;return 123;}}
class StackSplitProbe {
 static void yes(boolean v){if(!v)throw new AssertionError();}
 static void miss(Game g,int idx){g.R[2]=idx;NativeLocalThumbDispatch.B0.target0(g);yes(g.R[2]==123&&g.last==g.R[1]+idx);}
 public static void main(String...a){Game g=new Game();int[] r=g.R;r[13]=0x03007000;r[1]=${ROM+table};
  for(int i=0;i<7;i++){r[${raw}]=i;r[2]=4*i;
   NativeLocalThumbDispatch.B0.target0(g);
   yes(r[2]==new int[]{${targets.map(x=>ROM+x).join(",")}}[i]&&g.last==0);}
  miss(g,4);r[${raw}]=7;miss(g,28);r[${raw}]=1;
  g.publication+=4;miss(g,4);g.publication-=4;
  r[13]=0x04000000;miss(g,4);r[13]=0x03007000;
  r[1]+=16;miss(g,4);
 }}
`);
}
console.log("PASS split stack-based Thumb dispatch, exact cursor and fallback on two relocations");
