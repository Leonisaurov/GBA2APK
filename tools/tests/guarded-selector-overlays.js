"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const enums=require("../thumb-enum-tables"),video=require("../video-lowering"),ROM=0x08000000;
function build(shift){
    const rom=Buffer.alloc(0x2400),addr=p=>ROM+p+shift,h=(p,v)=>rom.writeUInt16LE(v,p+shift),w=(p,v)=>rom.writeUInt32LE(v,p+shift);
    const seq=(p,x)=>x.forEach((v,j)=>h(p+2*j,v));
    const lit=(p,r,q,v)=>{const k=(addr(q)-((addr(p)+4)&~3))/4;assert(Number.isInteger(k)&&k>=0&&k<=255);h(p,0x4800|r<<8|k);w(q,v);};
    const bl=(p,q)=>{const b=q-p-4;h(p,0xf000|b>>12&2047);h(p+2,0xf800|b>>1&2047);};
    const delay=0x220,delegate=0x460,source=0x1500;
    seq(delay-84,[0x6819,0x23af,0x009b,0x58cb,0x2b02,0xd91e]);
    seq(delay-48,[0x011a,0x1ad2,0x4c00,0x0113,0x1a9b,0x6b22,0x3201,0x6322,0x011b]);
    seq(delay-10,[0x20b0,0x4a00,0x009b,0x18d2,0x0080,0x6913,0x5809]);lit(delay-8,2,0x290,addr(source));
    [2,11,24].forEach((v,i)=>w(source+16+i*4,v));
    seq(delegate-132,[0x681a,0x23af,0xb570,0x009b,0x58d3,0x0004,0xb088,0x2b00,0xd029,0x2b02,0xd934]);
    h(delegate-104,0xa802);bl(delegate-102,0x600);
    seq(delegate-4,[0x4a00,0x009b,0x5899,0xe7c9]);lit(delegate-4,2,0x500,addr(source+16));
    const lo=0x640,hi=0x680;
    seq(lo,[0x4800,0x210f,0x7041,0x2100,0x7201,0x4800,0x2100,0x7281,0x7301,0x7381]);
    lit(lo,0,0x664,0x04000000);lit(lo+10,0,0x664,0x04000000);
    seq(hi,[0x4800,0x4900,0x4a00,0x5242,0x3102,0x2200,0x5242,0x3102,0x2200,0x3102,0x5242,0x2110,
        0x7241,0x2111,0x72c1,0x2112,0x7341,0x2113,0x73c1]);
    lit(hi,0,0x6b0,0x04000000);lit(hi+2,1,0x6b4,0);lit(hi+4,2,0x6b8,0);
    const loader=0x700,select=0x800,frame=0x900,mapBank=0x1700,destBank=0x1720,frameBank=0x1800;
    const firstMap=0x1a00,firstFrame=0x1b00;
    seq(loader,[0xb500,0xb430,0x1c04,0x1c0d,0x8820,0x2800,0xd109,0x8860,0x0080,0x2100,0x3404,
        0x4288,0xd004,0x5862,0x506a,0x3104,0xe7f9,0xe7ff,0xbc30,0xbc01,0x4700]);
    seq(select,[0x4900,0x0080,0x5808,0x4900,0x6809,0x4a00,0x1889,0x4b00,0x469e,0xf800]);
    lit(select,1,0x840,addr(mapBank));lit(select+6,1,0x844,addr(destBank));
    lit(select+10,2,0x848,0);lit(select+14,3,0x84c,addr(loader));
    for(let i=0;i<4;i++){const p=firstMap+i*12;h(p+2,2);w(mapBank+4*i,addr(p));w(destBank+4*i,0x06008000+2048*i);}
    seq(frame,[0xb500,0xb4f0,0x4c00,0x7c25,0x7c66,0x1c28,0x0080,0x4f00,0x583f,0x2f00,
        0xd102,0x2000,0x6120,0xe7f3,0x2e00,0xd104,0x1c38,0x4900,0x4b00,0x469e,0xf800]);
    lit(frame+4,4,0x940,0x02000100);lit(frame+14,7,0x944,addr(frameBank));
    lit(frame+34,1,0x948,0x06000000);lit(frame+36,3,0x94c,addr(loader));
    for(let i=0;i<5;i++){const p=firstFrame+i*36;h(p+2,8);w(frameBank+4*i,addr(p));}
    const e=enums.prepare(rom).sites,v=new Map(),meta=video.discover(rom,v,new Set());
    assert.equal(e.size,2);assert.equal(v.size,2);assert.equal(meta.trim().split("\n").length,9);
    const cases=[
        {stmt:e.get(addr(delay)),rd:3,base:2,index:-1,ptr:addr(source),delta:16,first:0,vals:[2,11,24]},
        {stmt:e.get(addr(delegate)),rd:1,base:2,index:3,ptr:addr(source+16),delta:0,first:4,vals:[11,24]},
        {stmt:v.get(addr(select+4)),rd:0,base:1,index:0,ptr:addr(mapBank),delta:0,first:0,vals:[0,1,2,3].map(i=>addr(firstMap+i*12))},
        {stmt:v.get(addr(frame+16)),rd:7,base:7,index:0,ptr:addr(frameBank),delta:0,first:0,vals:[0,1,2,3,4].map(i=>addr(firstFrame+i*36)).concat(0)},
    ];
    for(const x of cases){assert.equal(x.stmt.match(/readProvedCartWord/g)?.length,x.vals.length);assert.equal(x.stmt.match(/g\.rw/g)?.length,1);}
    return cases;
}
const cases=[...build(0),...build(0x200)];
if(process.argv.includes("--jvm")){
    const d=fs.mkdtempSync(path.join(os.tmpdir(),"selector-overlay-jvm."));
    try{
        fs.writeFileSync(path.join(d,"Probe.java"),`
class Probe {
  static int run(int k,Game g,int[] R){switch(k){
    ${cases.map((c,i)=>`case ${i}: ${c.stmt} return R[${c.rd}];`).join("\n")}
    default:throw new AssertionError();}}
  public static void main(String[] args){
    int[][] fields={${cases.map(c=>"{"+[c.base,c.index,c.ptr,c.delta,c.first,...c.vals].join(",")+"}").join(",")}};
    for(int k=0;k<fields.length;k++){
      int[] m=fields[k];int b=m[0],i=m[1],ptr=m[2],delta=m[3];
      for(int cell=0;cell<m.length-5;cell++)for(int overlay=-1;overlay<4;overlay++){
        Game g=new Game();int[] r=new int[16];int off=m[4]+4*cell;
        r[b]=i<0?ptr+off:ptr;if(i>=0)r[i]=off;g.at=ptr+off+delta;
        g.overlay=overlay;int original=m[5+cell];g.backing=original;
        int expected=overlay<0?original:(original&~(255<<(8*overlay)))|(0xa6<<(8*overlay));
        if(run(k,g,r)!=expected||g.proved!=1||g.raw!=0)throw new AssertionError("lane "+k+":"+cell+":"+overlay);
      }
      for(int fail=0;fail<4;fail++){
        Game g=new Game();int[] r=new int[16];
        int off=fail==0?m[4]+1:fail==1?m[4]+4*(m.length-5):fail==2?-4:m[4];
        r[b]=i<0?ptr+off:ptr;if(i>=0)r[i]=off;if(fail==3)r[b]+=0x4000;
        g.at=r[b]+(i>=0?r[i]:delta);
        if(run(k,g,r)!=0x5678||g.proved!=0||g.raw!=1)throw new AssertionError("fallback "+k+":"+fail);
      }
    }
  }
}
class Game {
  int raw,proved,at,backing,overlay;
  int rw(int a){if(a!=at)throw new AssertionError("raw address");raw++;return 0x5678;}
  int readProvedCartWord(int a,int v){if(a!=at||v!=backing)throw new AssertionError("proof address or backing");
     proved++;return overlay<0?v:(v&~(255<<(8*overlay)))|(0xa6<<(8*overlay));}
}
`);
        require("node:child_process").execFileSync("java",[path.join(d,"Probe.java")],{stdio:"inherit"});
    }finally{fs.rmSync(d,{recursive:true,force:true});}
}
console.log("typed selector overlays: four distinct readers, two relocations"+(process.argv.includes("--jvm")?", 182 JVM controls":""));
