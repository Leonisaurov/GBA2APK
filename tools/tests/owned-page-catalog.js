"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const mem=require("../guarded-memory").createGuardedMemory(),api=require("../vram-tile-uploads"),ROM=0x08000000,C=require("../bounded-scalar-fields").armReferenceCopyBody();
for(let i=0;i<2;i++){
    const b=Buffer.alloc(0x5900),d=i*0x30,p=0x220+d,pub=p-50,
        jump=0x1200+d,table=0x1300+d,thunk=0x900+d,bankSrc=0xa00+d,entry=0x03001000+d,
        asset=0x2000+d,pool=p+0x300,groups=[2,5,5,8,11,14,11],
        h=(q,v)=>b.writeUInt16LE(v,q),w=(q,v)=>b.writeUInt32LE(v>>>0,q),
        seq=(q,x)=>x.forEach((v,j)=>h(q+2*j,v)),
        lit=(q,r,to,v)=>{h(q,0x4800|r<<8|((to-((q+4)&~3))/4));w(to,v);},
        jumpTo=(q,v)=>h(q,0xe000|(((v-q-4)>>1)&2047)),bl=(q,v)=>{
            const x=(v-q-4)>>1;seq(q,[0xf000|(x>>11&2047),0xf800|(x&2047)]);};
    const stack=13+i;
    lit(pub,3,pool,ROM+jump);h(pub+2,0x9300|stack);
    seq(p-46,[0x6a75,0x2d00,0xd100,0xe008,0x1e6b,0x17da,0x4698,0x2303,0x4013,0x465a,0x4443,
        0x320d,0x69b7,0x109b,0x0152,0x69f4,0x9201,0x425b,0x2f06,0xd900,0,0x9900|stack,0x00ba,0x588a,0x4697]);
    jumpTo(p-6,p+0x3a0);h(p+0x3a0,0x4770);
    const cases=groups.map((_,j)=>p+0x40+0x34*j);
    cases.forEach((a,j)=>{
        w(jump+4*j,ROM+a);seq(a,[0,0x3300|groups[j],0x009b,0x18d2,0x9b01,0x0158,0,0x6d11,0x469c,0x22c0,0x4460,0x0092]);
        lit(a,2,pool+4+8*j,ROM+table);lit(a+12,3,pool+8+8*j,0x06010000);bl(a+24,thunk);
    });
    w(thunk,0xe7fd4778);w(thunk+4,0xe51ff004);w(thunk+8,entry+56);
    C.forEach((v,j)=>w(bankSrc+4*j,v));
    const bank={source:ROM+bankSrc,dest:entry,bytes:C.length*4,instructions:C.map((_,j)=>({offset:4*j,width:4,thumb:false}))};
    const pages=Array.from({length:15},(_,j)=>ROM+asset+(j+4)%15*768);
    pages.forEach((x,j)=>{w(table+80+4*j,x);for(let k=0;k<768;k++)b[x-ROM+k]=(j*11+7*k+i)&255;});
    const scan=x=>api.inspectOwnedPages(x,ROM+p,[bank]),plan=scan(b);
    assert.deepEqual(plan.pages,pages);
    for(const [q,v] of [[cases[2]+14,0x6851],[cases[3]+2,0x3306],[cases[1]+18,0x22a0],[p-6,0xe7fc],[bankSrc+72,0],[table+80+4,0]]){
        const m=Buffer.from(b);m.writeUInt16LE(v,q);assert.equal(scan(m),null,q.toString(16));
    }
    const next=Buffer.from(b);next.writeUInt32LE(0xffffffff,table+140);assert.deepEqual(scan(next),plan);
    for(let j=0;j<20;j++)next.writeUInt32LE(0xdead0000+j,table+4*j);
    assert.deepEqual(scan(next),plan);
    const emitted=api.vramTileUploads(b,[bank]);assert.equal(emitted.pagePlans.length,1);assert.equal(emitted.tableSites.size,7);
    if(!process.argv[2])continue;
    const dir=path.join(process.argv[2],String(i));fs.mkdirSync(dir,{recursive:true});
    api.emit(dir,[],[],[],[],emitted.pagePlans);
    fs.writeFileSync(path.join(dir,"PageProbe.java"),`
package com.gba2apk.game;
class Program {static final boolean NO_CARTRIDGE=true;}
class Game {int[] R=new int[16];int last,shape,count,slot=32;
 int original(int a){last=a;return 123;} boolean cond(int n){return n==10;}final int SP=0x03006000,OWNER=0x02003000;
 int rw(int a){
   if(a==OWNER+24)return shape;if(a==OWNER+36)return count;
   if(a==SP+4||a==SP-28+32)return slot;
   if(a==SP+${4*stack})return ${ROM+jump};
   if(a==SP-20)return OWNER;if(a==SP-16)return shape;
   throw new AssertionError(a);
 }}
class PageProbe {
 static void read0(Game g){int[] R=g.R;${mem.lower("R[1]=g.original(R[2]+80);",[["page-pointer",emitted.tableSites.get(plan.arms[0].read)]])}}
 static void copy(Game g){int[] R=g.R;${mem.lower("g.original(R[1]);",[["page-chunk",emitted.sites.get(entry+72)]])}}
 static void ok(boolean yes){if(!yes)throw new AssertionError();}
 public static void main(String...a){
  Game g=new Game();int[] r=g.R,groups={${groups.join(",")}},pages={${pages.join(",")}},
   read={${plan.arms.map(x=>x.read).join(",")}},ret={${plan.arms.map(x=>x.link).join(",")}};
  for(int sh=0;sh<7;sh++)for(int n=1;n<=12;n++){
    g.shape=sh;g.count=n;int index=groups[sh]-(n-1)/4;
    r[13]=g.SP;r[11]=-12;r[7]=sh;r[6]=g.OWNER;r[3]=0x06010000;r[0]=32*g.slot;r[2]=${ROM+table}+4*index;
    ok(NativeVramTiles.Page0.pointer(g,read[sh])==pages[index]);
    if(sh==0){g.last=0;read0(g);ok(g.last==0&&r[1]==pages[index]);}
    ok(NativeVramTiles.Page0.pointer(g,read[(sh+1)%7])==-1);
    r[2]+=4;ok(NativeVramTiles.Page0.pointer(g,read[sh])==-1);
    if(sh==0){read0(g);ok(r[1]==123&&g.last==r[2]+80);}
    r[13]=g.SP-28;r[14]=ret[sh];
    for(int off=0;off<768;off+=32){
      r[1]=pages[index]+off;r[0]=0x06010000+32*g.slot+off;r[2]=736-off;
      ok(NativeVramTiles.Page0.chunk(g)==index*768+off);
      g.last=0;copy(g);ok(g.last==0);
      for(int j=0;j<32;j++)ok(((r[3+(j>>>2)]>>>(8*(j&3)))&255)==((index*11+7*(off+j)+${i})&255));
      ok(r[1]==pages[index]+off+32);
    }
    ok(NativeVramTiles.Page0.chunk(g)==-1);
    r[1]=pages[index];r[0]=0x06010000+32*g.slot;r[2]=736;r[14]++;
    ok(NativeVramTiles.Page0.chunk(g)==-1);copy(g);ok(g.last==pages[index]);r[14]--;g.count=13;
    ok(NativeVramTiles.Page0.chunk(g)==-1);
  }
 }
}
`);
}
console.log("PASS shape × tile-page catalog, seven arms, two independent relocation layouts");
