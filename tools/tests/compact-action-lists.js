"use strict";
const fs=require("node:fs"),path=require("node:path"),mem=require("../guarded-memory").createGuardedMemory();
const {inspect,rowOperand,prepare,emit}=require("../compact-action-lists"),a=require("node:assert/strict"),ROM=0x08000000;
const cfg=process.argv.includes("--cfg"),pages=["parity","identity","identity","zero","parity","identity","parity"],
    page=(piece,selector)=>cfg?(pages[piece]==="zero"?0:pages[piece]==="identity"?selector:selector&1):(selector&1);
for(let k=0;k<2;k++){
    const p=0x340+k*0x84,l=p+48,s=p-14,q=s-20,data=0x800+k*0x100,jump=0x700+k*0x10,
        pool=0x580+k*0x80,shape=0x700+k*16,sub=shape-12,record=shape+0x108,b=Buffer.alloc(0x1100);
    const h=(p,v)=>b.writeUInt16LE(v,p),w=(p,v)=>b.writeUInt32LE(v,p),
        seq=(p,x)=>x.forEach((v,i)=>h(p+2*i,v)),
        lit=(p,r,where,v)=>{h(p,0x4800|r<<8|((where-((p+4)&~3))/4));w(where,v);},
        call=(p,d)=>{const v=(d-p-4)>>1;seq(p,[0xf000|(v>>11&2047),0xf800|(v&2047)]);};
    const second=(record-8)>>>4,go=(p,d)=>h(p,0xe000|(((d-p-4)>>1)&2047));
    seq(q-70,[0,0x58e2,0,0x0113,0x18e3,0x1859,0x6809,0x3101,0xd000,0,
        0x2100|second,0x0109,0x1859,0x6809,0x3101,0xd000,0,0x0011,0x3100|second,0x0109,
        0x1861,0x6849,0x3101,0xd000,0]);
    lit(q-70,3,pool,shape+4);lit(q-66,1,pool+24,record-12);
    [52,38,22].forEach((d,j)=>{const stub=p+0x130+4*j;go(q-d,stub);h(stub,0x2100|j);go(stub+2,q);});
    seq(q-20,[0,0x468c,0x4463,0x681b,0x3301,0x1e59,0x418b,0x2103,0x425b,0x4019]);lit(q-20,1,pool+4,record);
    seq(q,[0,0x58e0,0,0x58e3,0x18c9,0x2300,0xad02,0x9503,0x9502,0x60ab]);
    lit(q,3,pool+8,shape);lit(q+4,3,pool+12,sub);
    seq(s,[0x0083,0x2806,0xd900,0xe025,0,0x58f6,0x46b7]);lit(s+8,6,pool+16,ROM+jump);
    for(let i=0;i<7;i++)w(jump+4*i,ROM+p+(i%2?0x60:0));
    h(p+0x60,0x2001);h(s+10+0x25*2,0x4770);
    seq(p,[0x0fd6,0x46b0,0x4694,0x44c4,0x4666,0x2201,0x4032,0x4646,0x1b92,0x181e,0x0093,
        0x00f6,0x189b,0x005b,0x1876,0x18f6,0x00b6,0x46b0,0x46a1,0x2600,0,0x4498,0x4643,
        0x200c,0x5d9c,0,0,0x0029,0x6084,0,0,0x68a8,0x1c41,0x60a9,0x2c07,0xd002,0x3601,0x2e04,0xd1ee]);
    lit(l-8,3,pool+20,ROM+data);call(l+2,p+0x100);call(l+10,p+0x110);
    for(let j=0;j<280;j++)b.set(j%4?[j%7,(j+2)%7,7,0]:[6,(j+2)%7,2,4],data+4*j);
    // Original fixture uses a syntactically valid but opaque alternate arm.
    // The CFG opt-in must reject it, then accept all three proved forms.
    a.equal(inspect(b,l,true),null);
    if(cfg){
        const destinations=pages.map(x=>x==="parity"?p:x==="identity"?p+18:p+0x60);
        destinations.forEach((dest,i)=>w(jump+4*i,ROM+dest));
        h(p+0x60,0x2200);go(p+0x62,p+18);
        go(s+6,p+0x90);h(p+0x90,0x4770);
        for(const [off,op] of [[p+0x60,0x2201],[p+0x60,0x2300],[p+0x62,0x46c0],
            [p+0x62,0xd0d6],[p+4,0x4695],[p+14,0x4647]]){
            const bad=Buffer.from(b);bad.writeUInt16LE(op,off);a.equal(inspect(bad,l,true),null);
        }
        for(const badEntry of [p+2,p+16,p+20,p+0x62]){
            const bad=Buffer.from(b);bad.writeUInt32LE(ROM+badEntry,jump+3*4);
            a.equal(inspect(bad,l,true),null);
        }
        const wrongJoin=Buffer.from(b);wrongJoin.writeUInt16LE(0xe000|(((p+20-(p+0x62)-4)>>1)&2047),p+0x62);
        a.equal(inspect(wrongJoin,l,true),null);
    }
    const plan=inspect(b,l,cfg);a.equal(plan.rows.length,280);
    if(cfg)a.deepEqual(plan.pages,pages);
    for(const [off,val] of [[s+2,7],[q-52,9],[p+0x134,2],[q-34,0],[l,0],[l+20,8],[pool+20,1],[jump+1,0],[data+4,8],[data+7,1]]){
        const bad=Buffer.from(b);bad[off]=val;
        a.equal(inspect(bad,l,cfg),null,off.toString(16));
    }
    const neighbor=Buffer.from(b);neighbor[data+1120]=0xff;a.deepEqual(inspect(neighbor,l,cfg),plan);
    for(let piece=0;piece<7;piece++)for(let selector=0;selector<4;selector++)for(let subtype=0;subtype<7;subtype++){
        const owner=k?0x03004000:0x02001000,priority=(piece+selector+subtype)%5,
            slots=new Map([[owner+shape,piece],[owner+shape+4,selector],[owner+sub,subtype]]);
        for(let j=0;j<4;j++)slots.set(owner+record-12+16*selector+4*j,j>=priority?1:-1);
        const read=q=>slots.get(q),index=page(piece,selector)*10+subtype+(priority===4?0:priority),at=ROM+data+160*piece+4*index;
        const row=plan.rows[piece*40+index],readIndex=n=>rowOperand(plan,at,owner,owner,n,read);
        for(let lane=0;lane<4;lane++)a.equal(readIndex(lane),lane<row.length?row[lane]:null);
        a.equal(rowOperand(plan,at+4,owner,owner,0,read),null);
        a.equal(rowOperand(plan,at,owner,owner+4,0,read),null);
        a.equal(readIndex(4),null);
        slots.set(owner+shape+4,-1);a.equal(readIndex(0),null);
    }
    const out=process.argv[2]&&path.join(process.argv[2],String(k));
    if(!out)continue;
    const prepared=prepare(b,cfg);a.deepEqual(prepared.plans,[plan]);
    fs.mkdirSync(out,{recursive:true});emit(out,prepared);
    if(cfg&&k===0&&process.env.COMPACT_ACTION_CPU_DRIVER){
        const driver=fs.readFileSync(process.env.COMPACT_ACTION_CPU_DRIVER);
        const image=Buffer.alloc(0x40100);
        driver.copy(image);b.copy(image,0x240,0x240);
        const half=(p,v)=>image.writeUInt16LE(v,p),word=(p,v)=>image.writeUInt32LE(v>>>0,p);
        half(p+0x100,0x4800);half(p+0x102,0x4770);word(p+0x104,0x02000800);
        half(p+0x110,0x4750); // after storing the ID, return to the ARM driver
        a.deepEqual(inspect(image,l,true),plan);
        fs.writeFileSync(path.join(out,"cpu.gba"),image);
        const rol=(v,n)=>(v<<n|v>>>(32-n))>>>0;
        let address=0,ids=0;
        for(let shape=0;shape<7;shape++)for(let selector=0;selector<4;selector++){
            const row=shape*40+10*page(shape,selector)+3;
            address=(rol(address,27)^(ROM+data+4*row))>>>0;
            ids=(rol(ids,27)^plan.rows[row][0])>>>0;
        }
        fs.writeFileSync(path.join(out,"cpu.expect"),[address,ids,28,0,0,0x7c592ab1,0,0,0,0]
            .map(v=>v.toString(16).padStart(8,"0")).join(" ")+"\n");
    }
    fs.writeFileSync(path.join(out,"ActionProbe.java"),`
package com.gba2apk.game;
class Program {static boolean NO_CARTRIDGE=true;}
class Game {
 int[] R=new int[16]; int shape=0,mode=0,subtype=0,priority=4,count=0,last;
 int rw(int p){
   if(p==R[13]+16)return count;
   if(p==R[9]+${shape})return shape;
   if(p==R[9]+${shape+4})return mode;
   if(p==R[9]+${sub})return subtype;
   int d=p-R[9]-${record-12}-16*mode;
   if(d>=0&&d<16&&(d&3)==0)return d/4==3&&priority==1?-1:d/4>=priority?1:-1;
   throw new AssertionError(p);}
 int rb(int p){last=p;return 123;}
}
class ActionProbe {
 static void read(Game g){int[] R=g.R;
 ${mem.lower("R[4]=g.rb(R[3]+R[6]);",[["compact-action-lists",prepared.sites.get(plan.load)]])}
 }
 static void yes(boolean ok){if(!ok)throw new AssertionError();}
 static void fallback(Game g){read(g);yes(g.R[4]==123&&g.last==g.R[3]+g.R[6]);}
 public static void main(String...args){
  Game g=new Game();int[] r=g.R;r[13]=0x03006e00;r[5]=r[13]+8;r[9]=${k?0x03003000:0x02001000};
  for(int piece=0;piece<7;piece++)for(int mode=0;mode<4;mode++)for(int sub=0;sub<7;sub++){
    g.shape=piece;g.mode=mode;g.subtype=sub;g.priority=(piece+mode+sub)%5;
    int page=${cfg?'piece==3?0:piece==1||piece==2||piece==5?mode:(mode&1)':'(mode&1)'};
    int row=piece*40+page*10+sub+(g.priority==4?0:g.priority);
    r[8]=r[3]=${ROM+data}+4*row;
    for(int lane=0;lane<4;lane++){r[6]=g.count=lane;g.last=0;
      read(g);
      if(row%4!=0&&lane==3)yes(r[4]==123&&g.last==r[3]+lane);
      else yes(g.last==0&&r[4]==(row%4==0?(lane==0?6:lane==1?(row+2)%7:lane==2?2:4):lane==0?row%7:lane==1?(row+2)%7:7));
    }
  }
  g.mode=0;g.shape=0;g.priority=4;g.subtype=0;r[8]=r[3]=${ROM+data};r[6]=g.count=0;read(g);yes(r[4]==6);
  // Priority lane 1 is present while lane 3 remains -1, matching
  // the case the incomplete final-lane-only model used to reject.
  g.shape=5;g.mode=1;g.subtype=2;g.priority=1;r[8]=r[3]=${ROM+data}+852;
  read(g);yes(r[4]==213%7);r[8]=r[3]=${ROM+data}+848;fallback(g);
  ${cfg?`
  // Zero arm must reject the old-but-in-bounds parity address.
  g.shape=3;g.mode=1;g.subtype=2;g.priority=1;r[8]=r[3]=${ROM+data}+492;
  read(g);yes(r[4]==123%7);
  r[8]=r[3]=${ROM+data}+532;fallback(g);
  // Identity must retain the high selector instead of masking it off.
  g.shape=5;g.mode=3;g.subtype=2;g.priority=1;r[8]=r[3]=${ROM+data}+932;
  read(g);yes(r[4]==233%7);
  r[8]=r[3]=${ROM+data}+852;fallback(g);`:''}
  g.mode=0;g.shape=0;g.priority=4;g.subtype=0;r[8]=r[3]=${ROM+data};
  r[8]+=4;fallback(g);r[8]-=4;
  r[5]+=4;fallback(g);r[5]-=4;
  g.count=1;fallback(g);g.count=0;
  r[9]=0x04000000;fallback(g);r[9]=0x02001000;
  r[6]=g.count=4;fallback(g);r[6]=g.count=0;
  g.mode=-1;fallback(g);g.mode=0;
  Program.NO_CARTRIDGE=false;fallback(g);
 }
}
`);

}
console.log("PASS 280 compact action lists from two relocated readers; reject wrong state, owner, extent and marker.");
