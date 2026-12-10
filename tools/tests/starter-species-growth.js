"use strict";
const assert=require("assert"),fs=require("fs"),os=require("os"),path=require("path"),ROM=0x08000000;
const {prepare,emit}=require("../starter-species-growth");
function fixture(shift){
  const rom=Buffer.alloc(0x3500),a=n=>ROM+n+shift, h=(n,v)=>rom.writeUInt16LE(v,n+shift),w=(n,v)=>rom.writeUInt32LE(v,n+shift);
  const seq=(p,x)=>x.forEach((op,i)=>{if(op!==null)h(p+2*i,op);});
  const bl=(p,d)=>{const x=d-p-4;h(p,0xf000|x>>12&2047);h(p+2,0xf800|x>>1&2047);};
  const lit=(p,r,d,v)=>{const x=(a(d)-((a(p)+4)&~3))/4;assert(Number.isInteger(x)&&x>=0&&x<=255);h(p,0x4800|r<<8|x);w(d,v);};
  const base=0x100,offset=0x300,tag=0x400,give=0x500,create=0x600,box=0x700,store=0xb00,set=0xc00,info=0xe00,exp=0x1400;
  const opcode=31;rom[offset+shift]=opcode;h(offset+1,0x8004);rom[offset+3+shift]=5;w(base+opcode*4,a(tag)|1);
  bl(tag+96,give);bl(give+54,create);bl(create+66,box);bl(create+76,set);bl(box+0x14c,store);bl(box+0x162,store);
  seq(give,[0xb5f0,0x4647,0xb480,0xb085]);seq(create,[0xb5f0,0x4647,0xb480,0xb087]);
  seq(create+70,[0x4640,0x2138,0xaa04]);
  seq(box,[0xb5f0,0x4657,0x464e,0x4645,0xb4e0,0xb088,0x1c07,0x9c10,0x9812,0x250e,0x446d,0x8029,0xae04,0x7032,0x466d,0x3511,0x702b]);
  seq(box+0x126,[0x466a,0x89d1,0x00c8,0x1a40,0x0080,0x1900,0x7cc1,0x20ca,0x0040,0x1c0a,0x4342,
    0x466b,0x7c18,0x0080,null,0x1840,0x1812,0x1c38,0x2119]);
  seq(box+0x150,[0x4669,0x89c8,0x00c2,0x1a12,0x0092,0x3412,0x1912,0x1c38,0x2120]);
  lit(box+0x124,4,box+0x1f0,a(info));lit(box+0x142,1,box+0x1f4,a(exp));
  const species=[2,5,9];
  for(const [j,id] of species.entries()){
    const p=info+28*id+shift;rom.fill(18,p,p+6);rom[p+19]=j+1;
  }
  return {rom,receipt:{kind:"starter-give-native",base:a(base),end:a(base+128),offset:a(offset),species,
    records:[{kind:"give-native-party-creature",offset:a(offset),target:a(tag)|1,opcode,operands:[0x8004]}],
    native:{box:a(box),give:a(give),create:a(create)}},site:a(box+0x132),
    mut:[offset+3,tag+96,give+54,give+6,create+66,create+6,box+0xa,box+0x16,box+0x12a,box+0x132,
      box+0x142,box+0x14c,box+0x15a,box+0x162,box+0x1f0,offset+1].map(x=>x+shift), growthOffset:info+28*2+19+shift};
}
const fs2=[fixture(0),fixture(0x400)];
for(const f of fs2){
  const p=prepare(f.rom,[f.receipt,f.receipt]);assert.equal(p.plans.length,1);
  assert.equal(p.sites.get(f.site),"R[1]=NativeStarterSpeciesGrowth.read0(g,R[0]);");f.plan=p.plans[0];
  for(const pos of f.mut){const bad=Buffer.from(f.rom);bad[pos]^=1;assert.equal(prepare(bad,[f.receipt]).plans.length,0,pos.toString(16));}
  const bad=Buffer.from(f.rom);bad[f.growthOffset]=6;assert.equal(prepare(bad,[f.receipt]).plans.length,0);
  assert.equal(prepare(f.rom,[{...f.receipt,species:[2,2,9]}]).plans.length,0);
  assert.equal(prepare(f.rom,[f.receipt],()=>true).plans.length,0);
}
if(process.argv.includes("--jvm")){
  const d=fs.mkdtempSync(path.join(os.tmpdir(),"species-growth-jvm."));
  try{
    emit(d,fs2.map(f=>f.plan));
    const generated=fs.readFileSync(path.join(d,"NativeStarterSpeciesGrowth.java"),"utf8").replace(/^package[^\n]*\n/,"");
    fs.writeFileSync(path.join(d,"Probe.java"),`
class Probe {
  public static void main(String[] args){
    int[][] sets={${fs2.map(f=>"{"+[...f.plan.links,...f.plan.rows.flatMap(x=>[x.id,x.row,x.growth])].join(",")+"}").join(",")}};
    for(int k=0;k<sets.length;k++)for(int row=0;row<3;row++)for(int fail=0;fail<9;fail++){
      Game g=new Game();int[] v=sets[k];int r=v[4+row*3];g.R[1]=v[3+row*3];g.R[13]=0x03007e00;
      g.st[15]=v[0];g.st[28]=v[1];g.st[39]=v[2];g.expected=r+19;
      switch(fail){case 1:r++;break;case 2:g.R[1]=0;break;case 3:g.R[13]++;break;case 4:g.st[15]^=2;break;
        case 5:g.st[28]^=2;break;case 6:g.st[39]^=2;break;case 7:g.miss=156;break;case 8:g.R[13]=0x03007f64;break;}
      int got=k==0?NativeStarterSpeciesGrowth.read0(g,r):NativeStarterSpeciesGrowth.read1(g,r);
      if(fail==0?(got!=v[5+row*3]+100||g.n!=1||g.f!=0):(got!=99||g.n!=0||g.f!=1))throw new AssertionError();
    }
  }
}
class Game {
  int[] R=new int[16],st=new int[40]; int n,f,miss=-1,expected;
  int rb(int at){f++;return 99;}
  int readProvedCartByte(int at,int backing){if(at!=expected)throw new AssertionError();n++;return backing+100;}
  boolean copyStackWordAvailable(int off){return off!=miss;}
  int copyStackWord(int off){return st[off/4];}
}
`+generated);
    require("child_process").execFileSync("java",[path.join(d,"Probe.java")],{stdio:"inherit"});
  }finally{fs.rmSync(d,{recursive:true,force:true});}
}
console.log("native species growth: 38 structural controls"+(process.argv.includes("--jvm")?", 54 JVM controls":""));
