"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),
    {vramTileUploads,emit}=require("../vram-tile-uploads"),ROM=0x08000000;
const copy=[0xe202c007,0xe1b021a2,0x0a000005,0xe92d07f0,0xe8b107f8,0xe8a007f8,0xe2522001,0x8afffffb,
    0xe8bd07f0,0xe25cc001,0x28b10008,0x28a00008,0x8afffffb,0xe12fff1e];
for(let i=0;i<2;i++){
    const b=Buffer.alloc(0x1400),d=i*0x80,arm=0x03001300+d,body=0x300+d,p=0x600+d,l=p+0x60,v=0x900+d,
        src=0xe00+d,dst=0x06012400+d,link=(ROM+p+12)|1;
    const h=(a,x)=>b.writeUInt16LE(x,a),w=(a,x)=>b.writeUInt32LE(x,a),seq=(a,...x)=>x.forEach((v,j)=>h(a+j*2,v));
    const lit=(a,r,cell,x)=>{h(a,0x4800|r<<8|(cell-((a+4)&~3))/4);w(cell,x);};
    const bl=(a,t)=>{const n=(t-a-4)>>1;seq(a,0xf000|((n>>11)&2047),0xf800|(n&2047));};
    copy.forEach((x,j)=>w(body+j*4,x));
    const bank={source:ROM+body,dest:arm,bytes:4*copy.length,instructions:copy.map((_,j)=>({offset:4*j,width:4,thumb:false}))};
    lit(p-4,4,l,ROM+src);lit(p-2,3,l+4,arm);seq(p,0x2208,0x0021);lit(p+4,0,l+8,dst);
    seq(p+6,0x9301);bl(p+8,v);seq(p+12,0x2d00,0xd001);seq(v,0x4718);
    for(let j=0;j<32;j++)b[src+j]=((j&3)<<4)|((j>>>1)&3);
    const found=vramTileUploads(b,[bank]);
    assert.deepEqual(found.plans[0].copies,[{link,source:ROM+src,dst,n:32}]);assert(found.sites.has(arm+16));
    for(const [at,x] of [[p,0x2209],[v,0x4710],[body+16,0x46c0],[p+6,0x9302]]){
        const bad=Buffer.from(b);bad.writeUInt16LE(x,at);assert(!vramTileUploads(bad,[bank]).sites.has(arm+16));
    }
    const broken={...bank,instructions:bank.instructions.filter(x=>x.offset!==16)};
    assert(!vramTileUploads(b,[broken]).sites.has(arm+16));
    const ordinary=require("../bounded-scalar-fields").armReferenceCopyBody(),copyBody=body+0x100,
        ordinaryDest=arm+0x300,veneer=v+0x20,q=p+20;
    ordinary.forEach((x,j)=>w(copyBody+4*j,x));
    w(veneer,0xe7fd4778);w(veneer+4,0xe51ff004);w(veneer+8,ordinaryDest+56);
    seq(q,0xab12,0x1c61,0x2220,0x0018,0x31ff,0x9300);bl(q+12,veneer);seq(q+16,0x2f00,0xd100,0xe000);
    for(let j=0;j<32;j++)b[src+256+j]=((j&3)<<4)|((j>>>1)&3);
    const secondary={source:ROM+copyBody,dest:ordinaryDest,bytes:4*ordinary.length,
        instructions:ordinary.map((_,j)=>({offset:4*j,width:4,thumb:false}))};
    const stage=x=>vramTileUploads(x,[bank,secondary]).plans.find(s=>s.first===ROM+q);
    assert.deepEqual(stage(b)?.copies,[{link:(ROM+q+16)|1,source:ROM+src+256,dst:72,n:32,stack:true}]);
    for(const edit of [q+10,q+8,q+12]){
        const bad=Buffer.from(b);bad[edit]^=1;assert(!stage(bad));
    }
    const route=p+36,q2=p+0xa0;
    seq(route,0x2f00,0xd100,0xe000|(((q2-route-8)>>1)&2047));
    seq(q2,0x0021,0x2208,0x31c0,0x9b01);
    lit(q2+8,0,q2+0xc0,dst+32);bl(q2+10,v);seq(q2+14,0x23dc,0x4699,0x2313,0x469a);
    for(let j=0;j<32;j++)b[src+192+j]=((j&3)<<4)|((j>>>1)&3);
    const more=x=>vramTileUploads(x,[bank,secondary]).plans.find(s=>s.first===ROM+p).copies;
    assert.deepEqual(more(b).at(-1),{link:(ROM+q2+14)|1,source:ROM+src+192,dst:dst+32,n:32});
    h(q2+6,0x9b02);assert.equal(more(b).length,1);h(q2+6,0x9b01);
    const qPool=q2+0xc4,indirect=v+6;seq(indirect,0x4740);
    lit(q2+0x16,3,qPool,ROM+src+96);seq(q2+0x18,0x469b,0x9b01,0x2612,0x4698,0x9702,0xe00e);
    seq(q2+0x24,0x0020);lit(q2+0x26,3,qPool+4,0x06010000);seq(q2+0x28,0x469c,0x4448,0x19c0,0x0140,0x2208);
    lit(q2+0x32,1,qPool+8,ROM+src+32);seq(q2+0x34,0x4460);bl(q2+0x36,indirect);seq(q2+0x3a,0x3e01,0x2e00,0xd100);
    seq(q2+0x42,0x4653,0x2703,0x1b9b,0x109c,0x00a4,0x401f,0x42b5,0xdbe8,0xd033,0x0020);
    lit(q2+0x56,3,qPool+12,0x06010000);seq(q2+0x58,0x469c,0x4448,0x19c0,0x0140,0x2208,0x4659,0x4460);
    bl(q2+0x66,indirect);seq(q2+0x6a,0xe7e6);
    for(let j=0;j<32;j++){b[src+32+j]=((j&3)<<4)|((j>>>1)&3);b[src+96+j]=(((j&3)+1)<<4)|(((j>>>1)&3)+1);}
    const fill=()=>vramTileUploads(b,[bank,secondary]).dispatches.flat().filter(r=>r.fastOwner);
    assert.deepEqual(fill().map(r=>[r.source,r.dst,r.repeat]),[[ROM+src+32,0x06011ba0,18],[ROM+src+96,0x06011ba0,18]]);
    h(q2+0x48,0x109d);assert.equal(fill().length,0);
    if(process.argv[2]){
        const dir=path.join(process.argv[2],String(i));fs.mkdirSync(dir,{recursive:true});
        emit(dir,found.dispatches);
        fs.writeFileSync(path.join(dir,"FastProbe.java"),`package com.gba2apk.game;
class Game { int[] R=new int[16];int rw(int a){throw new Error("unrelated read");}}
public class FastProbe{
public static void main(String[] a){
Game g=new Game(); int[] r=g.R;r[0]=${dst};r[1]=${ROM+src};r[2]=1;r[14]=${link};
if(NativeVramTiles.Site0.find(g)<0)throw new Error("missing fast tile");
NativeVramTiles.Site0.apply(g);
int[] words={${Array.from({length:8},(_,j)=>"0x"+b.readUInt32LE(src+4*j).toString(16)).join(",")}};
for(int i=0;i<8;i++)if(r[i+3]!=words[i])throw new Error("word");
if(r[1]!=${ROM+src+32})throw new Error("advance");
r[1]-=32;r[2]=0;if(NativeVramTiles.Site0.find(g)>=0)throw new Error("bytes accepted as words");
r[2]=1;r[12]=1;if(NativeVramTiles.Site0.find(g)>=0)throw new Error("unproved remainder");
r[12]=0;r[0]+=32;if(NativeVramTiles.Site0.find(g)>=0)throw new Error("neighbor");
}
}`);
    }
}
console.log("PASS scoped fast tile ownership and ABI negatives across two relocations");
