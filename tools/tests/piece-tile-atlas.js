"use strict";
const A=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),
    {vramTileUploads,emit}=require("../vram-tile-uploads"),C=require("../bounded-scalar-fields").armReferenceCopyBody(),ROM=0x08000000;
for(let i=0;i<2;i++){
    const r=Buffer.alloc(0x3000),d=i*0x80,p=0x640+d,u=p+50,t=u-4,arm=0x03001080+d,thunk=0x1000+d,head=0x800+d,
        atlas=0x1500+d,order=[4,2,0,3,1].map(k=>atlas+k*896),link=(ROM+u+4)|1;
    const h=(a,v)=>r.writeUInt16LE(v,a),w=(a,v)=>r.writeUInt32LE(v,a),seq=(a,...xs)=>xs.forEach((v,j)=>h(a+2*j,v));
    const lit=(a,n,p,v)=>{h(a,0x4800|n<<8|(p-((a+4)&~3))/4);w(p,v);};
    const bl=(a,b)=>{const n=(b-a-4)>>1;seq(a,0xf000|((n>>11)&2047),0xf800|(n&2047));};
    const go=(a,b)=>h(a,0xe000|(((b-a-4)>>1)&2047));
    C.forEach((x,j)=>w(0x300+4*j,x));w(thunk,0xe7fd4778);w(thunk+4,0xe51ff004);w(thunk+8,arm+56);
    const bank={source:ROM+0x300,dest:arm,bytes:4*C.length,instructions:C.map((_,j)=>({offset:j*4,width:4,thumb:false}))};
    seq(p-70,0xb5f8,0x46de,0x4657,0x4645,0x464e,0xb5e0,0x0005,0x4681,0x2201);
    lit(p-4,3,head,ROM+order[0]);seq(p-2,0x2700,0x469a,0x464b,0x68db,0x469b,0x2020);bl(p+10,thunk);
    seq(p+14,0x465b,0x0099,0x4643,0x19c9,0x0006,0x0149,0x2b03,0xd100);
    seq(p+32,0xdc64,0x2b01,0xd067,0x2b02,0xd15e);lit(p+42,3,head+4,ROM+order[1]);
    seq(t-2,0x18c9,0x2220,0x0030);bl(u,thunk);seq(u+4,0x0031,0x2300,0x01ba,0x444a,0x8808);
    seq(u+0x92,0x2b04,0xd1ba,0x0030,0x3701);bl(u+0x9a,thunk);seq(u+0x9e,0x3404,0x3510,0x2f04,0xd194);
    seq(u+0xb6,0x4451);go(u+0xb8,t);seq(u+0xba,0x2b04,0xd1fb);
    [0xbe,0xc4,0xca].forEach((x,j)=>{lit(u+x,3,head+8+4*j,ROM+order[j+2]);seq(u+x+2,0x18c9);go(u+x+4,t);});
    const single=0x920+d,salt=0xa20+d,spool=0xb00+d,slink=(ROM+single+44)|1;
    seq(single-10,0xb083,0x2020,0x589e);bl(single-4,thunk);
    seq(single,0x00ad,0x19ed,0x9000,0x016d,0x2e03,0xd100);
    go(single+12,salt);seq(single+14,0xdd00);go(single+16,salt+24);
    seq(single+18,0x2e01,0xd100);go(single+22,salt+6);
    seq(single+24,0x2e02,0xd100);go(single+28,salt+12);
    lit(single+30,1,spool,ROM+order[0]);seq(single+32,0x1869,0x9e00,0x2220,0x0030);
    bl(single+40,thunk);
    seq(salt+24,0x2e04,0xd000);go(salt+28,single+30);
    [salt,salt+6,salt+12,salt+30].forEach((a,j)=>{
        lit(a,1,spool+4*(j+1),ROM+order[j+1]);seq(a+2,0x1869);go(a+4,single+34);
    });
    const held=0xc00+d,ha=0xc80+d,hpool=0xe00+d,hlink=(ROM+held+42)|1;
    seq(held-8,0x2020,0x589e);bl(held-4,thunk);
    seq(held,0x00ad,0x4455,0x4680,0x016d,0x2e03,0xd100);
    go(held+12,ha);seq(held+14,0xdd00);go(held+16,ha+24);
    seq(held+18,0x2e01,0xd100);go(held+22,ha+6);
    seq(held+24,0x2e02,0xd000);go(held+28,ha+12);
    lit(held+30,1,hpool,ROM+order[0]);seq(held+32,0x1869,0x2220,0x4640);
    bl(held+38,thunk);
    seq(ha+24,0x2e04,0xd100|(((ha+12-(ha+26)-4)>>1)&255));
    [ha,ha+6,ha+12,ha+28].forEach((a,j)=>{
        lit(a,1,hpool+4*(j+1),ROM+order[j+1]);seq(a+2,0x1869);go(a+4,held+34);
    });
    for(let j=0;j<140;j++)for(let k=0;k<32;k++)r[atlas+32*j+k]=(j+k*7+i)&255;
    const scan=x=>vramTileUploads(x,[bank]),got=scan(r),proof=got.gridPlans.find(x=>x.tileAtlas);
    A.deepEqual(proof.bases,order.map(x=>ROM+x));A.equal(proof.link,link);A.deepEqual(proof.single,[slink]);A.deepEqual(proof.held,[hlink]);
    for(const at of [held+2,held+4,held+36,ha+26,hpool+16]){
        const bad=Buffer.from(r);bad[at]^=1;A.deepEqual(scan(bad).gridPlans.find(x=>x.tileAtlas).held,[]);
    }
    for(const at of [single-10,single+30,single+40,salt+4,spool+16]){
        const bad=Buffer.from(r);bad[at]^=1;A.deepEqual(scan(bad).gridPlans.find(x=>x.tileAtlas).single,[]);
    }
    for(const at of [u+0xc2,p+24,u+0xa2,head+4]){const copy=Buffer.from(r);copy[at]^=1;A(!scan(copy).gridPlans.some(x=>x.tileAtlas));}
    if(process.argv[2]){
        const dir=path.join(process.argv[2],String(i));fs.mkdirSync(dir,{recursive:true});emit(dir,[],[proof]);
        fs.writeFileSync(path.join(dir,"TileProbe.java"),`package com.gba2apk.game;
class Game { int[] R = new int[16]; int dst=0x02002000; int rw(int a){return a==0x0300201c?dst:0;} }
public class TileProbe {
public static void main(String[] a){
int[] base={${order.map(x=>ROM+x).join(",")}}; Game g=new Game();int[] v=g.R;
for(int k=0;k<5;k++)for(int p=0;p<7;p++)for(int o=0;o<4;o++){
v[0]=v[6]=0x02000200;v[14]=${link};v[2]=0;v[7]=o;v[10]=base[0];v[11]=p;
int index=4*p+o, expected=(base[k]-${ROM+atlas})/32+index+${i};
v[1]=base[k]+32*index;
if(!NativeVramTiles.Grid0.matches(g))throw new AssertionError("missing tile");
NativeVramTiles.Grid0.apply(g);
for(int j=0;j<32;j++)if(((v[3+(j>>>2)]>>>(8*(j&3)))&255)!=((expected+7*j)&255))throw new AssertionError("wrong tile byte");
if(v[1]!=base[k]+32*index+32)throw new AssertionError("advance");
}
for(int k=0;k<5;k++)for(int j=0;j<28;j++){
v[13]=0x03002000;v[0]=v[6]=g.dst;v[14]=${slink};v[2]=0;v[7]=j&3;v[5]=32*j;v[11]=-1;v[10]=0;
v[1]=base[k]+v[5];
if(!NativeVramTiles.Grid0.matches(g))throw new AssertionError("single owner");
NativeVramTiles.Grid0.apply(g);
for(int m=0;m<32;m++)if(((v[3+(m>>>2)]>>>(8*(m&3)))&255)!=(((base[k]-${ROM+atlas})/32+j+${i}+7*m)&255))throw new AssertionError("single byte");
}
v[5]=0;v[7]=0;v[1]=base[0];g.dst+=4;
if(NativeVramTiles.Grid0.matches(g))throw new AssertionError("saved owner");
g.dst-=4;v[5]=896;v[1]+=896;
if(NativeVramTiles.Grid0.matches(g))throw new AssertionError("neighbor");
for(int k=0;k<5;k++)for(int j=0;j<28;j++){
v[0]=v[8]=g.dst;v[6]=0;v[14]=${hlink};v[10]=j&3;v[5]=32*j;
v[1]=base[k]+v[5];
if(!NativeVramTiles.Grid0.matches(g))throw new AssertionError("held owner");
NativeVramTiles.Grid0.apply(g);
for(int m=0;m<32;m++)if(((v[3+(m>>>2)]>>>(8*(m&3)))&255)!=(((base[k]-${ROM+atlas})/32+j+${i}+7*m)&255))throw new AssertionError("held byte");
}
v[5]=0;v[10]=0;v[1]=base[0];v[8]+=4;
if(NativeVramTiles.Grid0.matches(g))throw new AssertionError("wrong high owner");
v[14]=${link};v[0]=v[6]=0x02000200;
v[7]=0;v[11]=7;v[10]=base[0];v[1]=base[0]+7*4*32;
if(NativeVramTiles.Grid0.matches(g))throw new AssertionError("neighbor");
v[11]=0;v[1]=base[0];v[0]=0x06000000;
if(NativeVramTiles.Grid0.matches(g))throw new AssertionError("wrong buffer");
}
}`);
    }
}
console.log("PASS five exact piece atlases, seven kinds and four rotations across two relocations");
