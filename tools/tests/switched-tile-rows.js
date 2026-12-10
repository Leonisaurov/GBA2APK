"use strict";
const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict"),ROM=0x08000000;
const api=require("../vram-tile-uploads");
const arm=[0xe202c007,0xe1b021a2,0x0a000005,0xe92d07f0,0xe8b107f8,0xe8a007f8,0xe2522001,
    0x8afffffb,0xe8bd07f0,0xe25cc001,0x28b10008,0x28a00008,0x8afffffb,0xe12fff1e];
for(let i=0;i<2;i++){
    const b=Buffer.alloc(0x2400),p=0x220+i*0x80,table=0x900+i*0x40,map=0xa00+i*0x40,
        hook=p+0x180,fall=p+0x68,leave=p+32,producer=p-52,pool=p+0x200,code=0x1000,
        entry=0x03000400+i*0x90,arms=[p+0x80,p+0xa0,p+0xc0,p+0xe0],join=arms[0]+12;
    const h=(q,v)=>b.writeUInt16LE(v,q),w=(q,v)=>b.writeUInt32LE(v>>>0,q),
        seq=(q,...ops)=>ops.forEach((v,k)=>h(q+2*k,v)),
        br=(q,d)=>h(q,0xe000|((d-q-4)>>1&2047)),
        bl=(q,d)=>{const v=(d-q-4)>>1;seq(q,0xf000|(v>>11&2047),0xf800|(v&2047));},
        lit=(q,r,slot,v)=>{h(q,0x4800|r<<8|((slot-((q+4)&~3))>>2));w(slot,v);};
    lit(producer,3,pool,ROM+table);h(producer+2,0x4698);
    seq(p-22,0x882b,0x2b00,0xd017,0x683a,0x6a92,0x3a07,0x2a04,0xd900,0,0x4640,0x0091,0x5841,0x468f);
    br(p-6,fall);
    seq(leave,0x3502,0x3620,0x42ac,0xd1e0);
    h(fall,0x2001);br(fall+2,leave);
    h(hook,0x4718);
    [fall,...arms].forEach((v,j)=>w(table+4*j,ROM+v));
    const permutation=[4,1,3,5,7,6,2,0],bases=arms.map((_,j)=>0x1400+0x100*j+i*0x20);
    permutation.forEach((v,j)=>h(map+2*j,v));
    arms.forEach((q,j)=>{
        lit(q,2,pool+4+8*j,ROM+map);seq(q+2,0x111b,0x005b,0x5a99);
        lit(q+8,3,pool+8+8*j,ROM+bases[j]);h(q+10,0x0149);
        if(j)br(q+12,join);
        for(let k=0;k<256;k++)b[bases[j]+k]=(5*k+j)&255;
    });
    seq(join,0x18c9,0x2208,0x0030);lit(join+6,3,pool+36,entry);bl(join+8,hook);br(join+12,leave);
    arm.forEach((v,j)=>w(code+4*j,v));
    const bank={source:ROM+code,dest:entry,bytes:arm.length*4,instructions:arm.map((_,j)=>({offset:j*4,width:4,thumb:false}))};
    const scan=image=>api.vramTileUploads(image,[bank]),plan=scan(b),rows=plan.edgePlans.filter(x=>x.switched);
    assert.equal(rows.length,4);
    for(const row of rows){assert.deepEqual(row.indices,permutation); assert.equal(row.fastEntry,entry);}
    for(const q of [arms[1]+6,arms[2]+12,p-8,join+12]){
        const bad=Buffer.from(b);bad[q]^=1;assert.ok(scan(bad).edgePlans.filter(x=>x.switched).length<4);
    }
    const noHook=Buffer.from(b);noHook[hook]^=1;assert.equal(scan(noHook).edgePlans.some(x=>x.fastEntry),false);
    const walk=0xc00+i*0x30, armLit=walk+0xf0, armStack=walk+0xc8, biasPool=walk+0x180,
        biasRows=[0x1a00,0x1b00].map(v=>v+0x20*i),biasMap=map-52;
    lit(walk-26,3,biasPool,ROM+biasMap);
    seq(walk-22,0x9302,0x464b,0x46d9,0x46a3);
    seq(walk,0x882b,0x2b00,0xd00c,0x68fa,0x6b12,0x2a05,0xd100,0,0x2a06,0xd100,0,
        0x2208,0x0030,0x9901,0,0,0x3620,0x3502,0x42b4,0xd1eb);
    br(walk+14,armLit);br(walk+20,armStack);
    lit(armLit,2,biasPool+4,ROM+biasMap);seq(armLit+2,0x111b,0x005b,0x18d2,0x8e91);
    lit(armLit+10,3,biasPool+8,ROM+biasRows[1]);seq(armLit+12,0x0149);br(armLit+14,armStack+16);
    seq(armStack,0x9a02,0x4694,0x111b,0x005b,0x4463,0x8e99);
    lit(armStack+12,3,biasPool+12,ROM+biasRows[0]);seq(armStack+14,0x0149,0x18c9,0x2208,0x0030);
    lit(armStack+22,3,biasPool+16,entry);bl(armStack+24,hook);br(armStack+28,walk+32);
    biasRows.forEach((base,j)=>{for(let k=0;k<256;k++)b[base+k]=(k*7+j)&255;});
    const bias=scan(b).edgePlans.filter(x=>x.biasedReg!==undefined);
    assert.deepEqual(bias.map(r=>[r.biasedReg,r.site,r.map,r.fastEntry]),
        [[3,ROM+armStack+10,ROM+map,entry],[2,ROM+armLit+8,ROM+map,entry]]);
    for(const q of [walk-22,walk+14,armStack+10,armLit+8,armLit+14]){
        const bad=Buffer.from(b);bad[q]^=1;assert.ok(!scan(bad).edgePlans.some(x=>x.biasedReg!==undefined));
    }
    const dir=process.argv[2]&&path.join(process.argv[2],String(i));
    if(!dir)continue;
    fs.mkdirSync(dir,{recursive:true});api.emit(dir,[],[],rows.concat(bias));
    fs.writeFileSync(path.join(dir,"SwitchedProbe.java"),`
package com.gba2apk.game;
class Game {int[] R=new int[16];int cell;int rh(int p){return cell;} }
class SwitchedProbe {
 static void ok(boolean p){if(!p)throw new AssertionError();}
 public static void main(String...a){Game g=new Game();int[] r=g.R;int s=${ROM+bases[2]};
  r[14]=${(ROM+join+12)|1};r[12]=0;r[3]=${entry};r[0]=r[6]=0x06010420;r[2]=1;r[5]=0x02000400;r[4]=r[5]+8;
  for(int i=0;i<8;i++){g.cell=i*16+3;int v=new int[]{${permutation.join(",")}}[i]*32;
   r[1]=s+v;r[3]=${entry};r[6]=r[0];r[5]=0x02000400;r[4]=r[5]+8;ok(NativeVramTiles.Edge2.fast(g)==v);NativeVramTiles.Edge2.apply(g);
   for(int k=0;k<32;k++)ok(((r[3+k/4]>>>(8*(k%4)))&255)==((5*(v+k)+2)&255));}
  g.cell=0;r[1]=s+4*32;r[3]=${entry};r[6]=r[0];r[5]=0x02000400;r[4]=r[5]+8;ok(NativeVramTiles.Edge2.fast(g)>=0);
  r[1]+=32;ok(NativeVramTiles.Edge2.fast(g)<0);r[1]-=32;
  g.cell=8*16;ok(NativeVramTiles.Edge2.fast(g)<0);g.cell=0;
  r[0]=r[6]=0x02000800;ok(NativeVramTiles.Edge2.fast(g)<0);
  r[14]=${(ROM+armStack+28)|1};r[3]=${entry};r[0]=r[6]=0x06010800;
  r[8]=0x02000600;r[9]=0;r[5]=r[8]+2;r[4]=r[0]+96;r[1]=${ROM+biasRows[0]}+4*32;
  ok(NativeVramTiles.Edge4.fast(g)==128);
  r[9]=12;r[5]+=24;ok(NativeVramTiles.Edge4.fast(g)==128);
  r[9]=16;ok(NativeVramTiles.Edge4.fast(g)<0);r[9]=12;
  r[5]+=8;ok(NativeVramTiles.Edge4.fast(g)<0);r[5]-=8;
  r[4]+=32;ok(NativeVramTiles.Edge4.fast(g)<0);r[4]-=32;
  r[8]+=8;ok(NativeVramTiles.Edge4.fast(g)<0);r[8]-=8;
  NativeVramTiles.Edge4.apply(g);ok(r[1]==${ROM+biasRows[0]}+5*32);
 }}
`);
}
console.log("PASS switched tile rows, relocated permutations, fast copy ownership");
