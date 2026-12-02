"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const {vramTileUploads,emit}=require("../vram-tile-uploads"),COPY=require("../bounded-scalar-fields").armReferenceCopyBody();
const ROM=0x08000000;
for(let i=0;i<2;i++){
    const b=Buffer.alloc(0x2000),p=0x600+0x20*i,pool=p+0x80,a=0x1300+0x80*i,entry=0x03001100+0x100*i,
        owner=0x03004000+i*0x80,dest=0x06010020+0x40*i,veneer=0xc00,link=ROM+p+13;
    const h=(p,v)=>b.writeUInt16LE(v,p),w=(p,v)=>b.writeUInt32LE(v>>>0,p),
        seq=(p,...a)=>a.forEach((op,j)=>h(p+2*j,op)),
        lit=(p,r,q,v)=>{h(p,0x4800|(r<<8)|((q-((p+4)&~3))/4));w(q,v);};
    COPY.forEach((op,j)=>w(0x300+4*j,op));
    const banks=[{source:ROM+0x300,dest:entry,bytes:COPY.length*4,
        instructions:COPY.map((op,j)=>({offset:j*4,width:4,thumb:false}))}];
    seq(p-8,0x3703,0x3618,0x2b0f,0xd1c9,0x2240);lit(p+2,1,pool,ROM+a);lit(p+4,0,pool+4,dest);
    const d=(veneer-(p+12))>>1;seq(p+6,0x9c04,0xf000|((d>>11)&2047),0xf800|(d&2047));
    lit(p+12,7,pool+8,owner);seq(p+14,0x2284,0x003e,0x23cc,0x3e18,0x01d2,0x0039,0x61b2);
    w(veneer,0xe7fd4778);w(veneer+4,0xe51ff004);w(veneer+8,entry+56);
    for(let j=0;j<64;j++)b[a+j]=((j+i)%5)*16+(((j>>>2)+i)%9);
    const fn=x=>vramTileUploads(x,banks),plan=fn(b),row=plan.plans[0]?.copies[0];
    assert.deepEqual(row,{source:ROM+a,dst:dest,link,n:64});
    for(const [at,value,sz] of [[p-6,0x361c,2],[p,0x2220,2],[pool+4,0x06000020,4],
        [veneer+8,entry+60,4],[pool+8,0x040000d4,4]]){
        const x=Buffer.from(b);x["writeUInt"+8*sz+"LE"](value,at);
        assert.equal(fn(x).plans.length,0);
    }
    const copy=Buffer.from(b);b.copy(copy,a+32,a,a+32);assert.equal(fn(copy).plans.length,0);
    const neighbor=Buffer.from(b);neighbor[a+64]=0x4a;assert.deepEqual(fn(neighbor).dispatches,plan.dispatches);
    if(process.argv[2]){
        const folder=path.join(process.argv[2],String(i));fs.mkdirSync(folder,{recursive:true});
        emit(folder,plan.dispatches);
        fs.writeFileSync(path.join(folder,"PairProbe.java"),`package com.gba2apk.game;
class Game{final int[] R=new int[16];int rw(int address){throw new AssertionError("unrelated");}}
public class PairProbe{
 public static void main(String[] a){
  Game g=new Game();int[] r=g.R;
  int start=${ROM+a},destination=${dest};
  for(int i=0;i<2;i++){
   r[0]=destination+32*i;r[1]=start+32*i;r[2]=32-32*i;r[14]=${link};
   if(NativeVramTiles.Site0.find(g)<0)throw new AssertionError("miss");
   NativeVramTiles.Site0.apply(g);
   int[] want={${Array.from({length:16},(_,j)=>"0x"+b.readUInt32LE(a+4*j).toString(16)).join(",")}};
   for(int j=0;j<8;j++)if(r[3+j]!=want[i*8+j])throw new AssertionError("word");
  }
  r[0]=destination+64;r[1]=start+64;r[2]=0;
  if(NativeVramTiles.Site0.find(g)>=0)throw new AssertionError("outside the pair");
  r[0]=destination;r[1]=start;r[2]=32;r[14]+=2;
  if(NativeVramTiles.Site0.find(g)>=0)throw new AssertionError("wrong caller");
 }
}
`);
    }

    seq(p-2,0xb570,0x2220,0x0004);lit(p+4,1,pool,ROM+a);lit(p+6,0,pool+4,dest);h(p+8,0xb086);
    const one=(veneer-p-14)>>1;seq(p+10,0xf000|((one>>11)&2047),0xf800|(one&2047),0x23ca);
    lit(p+16,2,pool+8,owner);seq(p+18,0x005b,0x50e2,0x0013,0x2650,0x2180,0x3b50,0x5b9d);
    lit(p+32,0,pool+12,0xfffffcff);seq(p+34,0x0089,0x4005,0x430d,0x539d,0x0016,0x25cc,0x3608,0x006d,0x5166);
    const asset=fn(b).plans[0]?.copies[0];
    assert.deepEqual(asset,{source:ROM+a,dst:dest,link:ROM+p+15,n:32});
    for(const at of [p+8,p+22,p+34,pool+12]){
        const bad=Buffer.from(b);bad[at]^=1;assert.equal(fn(bad).plans.length,0);
    }

    const gb=p+0x200, gp=pool+0x220,ga=a+0x220,gbSrc=ga+0x80,bgDest=0x06008800+i*0x100;
    seq(gb-12,0xb5f0,0x46de,0x4657,0x464e,0x4645,0xb5e0,0x2260,0xb08b);
    const c1=(veneer-gb-14)>>1,c2=(veneer-gb-28)>>1;
    lit(gb+4,1,gp,ROM+ga);h(gb+6,0x0006);lit(gb+8,0,gp+4,bgDest);
    seq(gb+10,0xf000|((c1>>11)&2047),0xf800|(c1&2047));
    lit(gb+14,3,gp+8,ROM+gbSrc);seq(gb+16,0x2240,0x0019);lit(gb+20,0,gp+12,bgDest+96);
    seq(gb+22,0x9302,0xf000|((c2>>11)&2047),0xf800|(c2&2047));
    lit(gb+28,7,gp+16,owner);seq(gb+30,0x077b,0xd000);
    for(let j=0;j<96;j++)b[ga+j]=[0,0x31,0x33][j%3];for(let j=0;j<64;j++)b[gbSrc+j]=0x50+(j%13);
    const bands=fn(b).plans.find(x=>x.first===ROM+gb);
    assert.deepEqual(bands?.copies,[
        {source:ROM+ga,dst:bgDest,link:ROM+gb+15,n:96},{source:ROM+gbSrc,dst:bgDest+96,link:ROM+gb+29,n:64},
    ]);
    for(const [q,x,size] of [[gb+16,0x2220,2],[gp+12,bgDest+64,4],[gp+8,ROM+ga+16,4]]){
        const bad=Buffer.from(b);bad["writeUInt"+(8*size)+"LE"](x,q);
        assert.ok(!fn(bad).plans.find(x=>x.first===ROM+gb));
    }

    const alt=gb+0x2e2,altDst=0x060100a0+i*0x80,ac=(veneer-alt-14)>>1;
    seq(alt-10,0x3603,0x3718,0x2b16,0xd1c7,0x9b03,0x2240,0x9902);
    lit(alt+4,0,(alt+0x50)&~3,altDst);seq(alt+6,0x4656,0x469a,0xf000|((ac>>11)&2047),0xf800|(ac&2047));
    seq(alt+16,0x2284,0x003d,0x23aa,0x3d18);
    assert.deepEqual(fn(b).plans.find(x=>x.first===ROM+gb).copies[2],
        {source:ROM+gbSrc,dst:altDst,link:ROM+alt+15,n:64});
    h(alt+2,0x9903);assert.equal(fn(b).plans.find(x=>x.first===ROM+gb).copies.length,2);
}
console.log("PASS exact linked alternative OBJ and adjacent BG uploads in two relocated scenes");
