"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),ROM=0x08000000;
const api=require("../maxmod-effect-memory"),ARM=require("../bounded-scalar-fields").armReferenceCopyBody(),out=process.argv[2];
const before=[0x7e32,0x4691,0x401a,0x9203,0x465a,0x3a01,0x9202,0x464a,0x421a,0xd100,0xe167];
const after=[0x2108,0x9a02,0xab02,0x185b,0x569b,0x1c5a,0xd005,0x18e3,0x2d00,0xd000,0xe15a,
    0x7ddd,0x7165,0x465b,0x1e58,0x281d,0xd900];
for(const [p,v,lit,source,entry,dest,map] of [
    [0x140,0x1b0,0x198,0x300,0x24,0x03000900,0x550],
    [0x2d0,0x3b0,0x330,0x500,0x10,0x03000040,0x130],
]){
    const b=Buffer.alloc(0x800),h=(at,n)=>b.writeUInt16LE(n,at),w=(at,n)=>b.writeUInt32LE(n>>>0,at);
    before.forEach((op,i)=>h(p-22+2*i,op));after.forEach((op,i)=>h(p+10+2*i,op));
    h(p,0x221e);h(p+2,0x4900|((lit-((p+6)&~3))/4));h(p+4,0xa804);
    h(p+6,0xf000);h(p+8,0xf800|((v-p-10)/2));
    const outer=dest+entry+220;
    w(v,0xe7fd4778);w(v+4,0xe51ff004);w(v+8,outer);w(lit,ROM+map);
    ARM.forEach((op,i)=>w(source+entry+4*i,op));
    for(let i=0;i<30;i++)b[map+i]=i%3===0?255:i%17;
    b[map+30]=0xfe;
    const instructions=ARM.map((_,i)=>({offset:entry+4*i,width:4,thumb:false}));
    const bank={source:ROM+source,dest,bytes:entry+4*ARM.length,instructions};
    const proof=(image,owner=bank)=>api.prepare(image,[owner]).sites;
    const plan=proof(b),key=n=>`${bank.source}:${dest}:${entry+n}`;
    assert.equal(plan.size,2);assert.equal(plan.get(key(108)).length,1);assert.equal(plan.get(key(128)).length,1);
    for(const at of [p+10,p+18,p-8,v+8,map+29,source+entry+128]){
        const bad=Buffer.from(b);bad[at]=at===map+29?254:bad[at]^1;
        assert.equal(proof(bad).size,0,at.toString(16));
    }
    const near=Buffer.from(b);near[map+30]=0x71;
    assert.deepEqual(proof(near),plan);
    assert.equal(proof(b,{...bank,source:bank.source+4}).size,0);
    const alt=Buffer.from(b),previous=p+0x100,altPool=previous+32,altMap=map+0x41,
        putH=(at,v)=>alt.writeUInt16LE(v,at);
    [0x3535,0x0628,0x0e00,0xd002,0x0680,0x0e00,0x7320,0x0032,0x0021,0xe016].forEach((op,i)=>putH(previous-20+2*i,op));
    putH(previous,0x221a);putH(previous+2,0x4900|((altPool-((previous+6)&~3))/4));
    putH(previous+4,0xe000|(((p+4-previous-8)>>1)&2047));
    alt.writeUInt32LE(ROM+altMap,altPool);
    for(let i=0;i<26;i++)alt[altMap+i]=i%2?255:i%9;
    const withAlt=proof(alt);
    assert.equal(withAlt.size,3);
    for(const at of [previous,previous+4,altPool,altMap+25]){
        const wrong=Buffer.from(alt);wrong[at]^=1;
        assert.equal(proof(wrong).size,2);
    }
    const neighbor=Buffer.from(alt);neighbor[altMap+26]=0xf0;assert.deepEqual(proof(neighbor),withAlt);
    if(!out||source!==0x300)continue;
    const fn=n=>{
        const {guard,assignment}=withAlt.get(key(n))[0];
        return `static boolean f${n}(Game g){int[] R=g.R;if(${guard}){${assignment}return true;}return false;}`;
    };
    const words=Array.from({length:7},(_,i)=>b.readUInt32LE(map+4*i)|0),half=b.readUInt16LE(map+28);
    fs.writeFileSync(path.join(out,"MaxmodEffectMemoryProbe.java"),`
package com.gba2apk.game;
class Program {static boolean NO_CARTRIDGE=true;static int ROM_LENGTH=2048;}
class Game {int[] R=new int[16];int flags=10,caller=${(ROM+p+10)|1};
 int rw(int a){if(a==R[13])return R[13]+24;if(a==R[13]+4)return caller;throw new AssertionError();}
 boolean cond(int n){return flags==n;}}
class MaxmodEffectMemoryProbe {
 ${fn(108)}
 ${fn(128)}
 ${fn(204)}
 static void yes(boolean p){if(!p)throw new AssertionError();}
 public static void main(String[] args){
  Game g=new Game();int[] R=g.R;int base=${ROM+map};R[13]=0x03001000;R[14]=${outer+8};
  for(int i=0;i<7;i++){
   int idx=i*4;R[0]=R[13]+24+idx;R[1]=base+idx;R[2]=26-idx;
   yes(f108(g)&&R[1]==base+idx+4&&R[3]==new int[]{${words.join(",")}}[i]);
  }
  R[0]=R[13]+52;R[1]=base+28;R[2]=0;yes(!f128(g));g.flags=2;
  yes(f128(g)&&R[3]==${half}&&R[1]==base+30);
  R[1]=base+30;R[0]=R[13]+54;yes(!f128(g));
  R[1]=base+28;R[0]=R[13]+51;yes(!f128(g));
  R[0]=R[13]+52;g.caller+=2;yes(!f128(g));g.caller-=2;
  R[14]+=4;yes(!f128(g));R[14]-=4;R[2]=1;yes(!f128(g));
  int alt=${ROM+altMap};
  g.flags=10;
  for(int i=0;i<26;i++){R[0]=R[13]+24+i;R[1]=alt+i;R[2]=25-i;
    yes(f204(g)&&R[1]==alt+i+1&&R[3]==((i%2)!=0?255:i%9));}
  R[0]=R[13]+50;R[1]=alt+26;R[2]=-1;yes(!f204(g));
  R[0]=R[13]+24;R[1]=alt;R[2]=26;yes(!f204(g));
  R[2]=25;g.caller+=2;yes(!f204(g));g.caller-=2;g.flags=2;yes(!f204(g));
  System.out.println("PASS exact seven words and two-byte tail, wrong caller or cadence rejected");
 }
}
`);
}
console.log("PASS two relocated effect-memory maps, signed slots and exact transport bounds");
