"use strict";
const assert=require("assert"),fs=require("fs"),os=require("os"),path=require("path"),ROM=0x08000000;
const {prepare,emit}=require("../starter-species-tail");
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
  const friendly=store+0x1e0, jump=store+0x98;
  seq(store,[0xb5f0,0x4657,0x464e,0x4645,0xb4e0,0x1c07,0x468a,0x1c14]);
  seq(store+0x80,[0x4650,0x2850,0xd900,0xe2c0,0x0080,null,0x1840,0x6800,0x4687]);lit(store+0x8a,1,store+0x94,a(jump));
  w(jump+0x20*4,a(friendly));seq(friendly,[0x7820,0x4641,0x7248,0xe190]);
  lit(box+0x294,2,box+0x2c0,a(info));seq(box+0x296,[0x466b,0x89d9,0x00c8,0x1a40,0x0080,0x1880,0x7dc0,
    0x2800,0xd008,0x9805,0x2101,0x4008,0x9006,0x1c38,0x212e,0x464a]);bl(box+0x2b6,store);
  const species=[2,5,9];
  for(const [j,id] of species.entries()){
    const p=info+28*id+shift;rom.fill(18,p,p+6);rom[p+19]=j+1;rom[p+18]=60+j;rom[p+23]=j;
  }
  return {rom,receipt:{kind:"starter-give-native",base:a(base),end:a(base+128),offset:a(offset),species,
    records:[{kind:"give-native-party-creature",offset:a(offset),target:a(tag)|1,opcode,operands:[0x8004]}],
    native:{box:a(box),give:a(give),create:a(create)}},sites:[a(friendly),a(box+0x2a2)],ambiguous:[jump+0x20*4,friendly,store+0x8a,box+0x294,box+0x2a2,box+0x2b6].map(x=>x+shift),
    mut:[offset+3,tag+96,give+54,give+6,create+66,create+6,box+0xa,box+0x16,box+0x12a,box+0x132,
      box+0x142,box+0x14c,box+0x15a,box+0x162,box+0x1f0,offset+1].map(x=>x+shift), growthOffset:info+28*2+19+shift};
}
const fixtures=[fixture(0),fixture(0x400)];
const plans=[];
for(const f of fixtures)
  for(const [j,phase] of ["friendship","ability"].entries()){
    const p=prepare(f.rom,[f.receipt,f.receipt],phase);
    assert.equal(p.sites.size,1);assert.equal(p.plans[0].site,f.sites[j]);plans.push(p.plans[0]);
    for(const pos of f.ambiguous.slice(j*3,j*3+3)){
      const bad=Buffer.from(f.rom);bad[pos]^=1;assert.equal(prepare(bad,[f.receipt],phase).plans.length,0,pos.toString(16));
    }
    assert.equal(prepare(f.rom,[f.receipt],"all").sites.size,0);
    assert.equal(prepare(f.rom,[f.receipt],phase,()=>true).sites.size,0);
  }
if(process.argv.includes("--jvm")){
  const d=fs.mkdtempSync(path.join(os.tmpdir(),"starter-species-tail-jvm."));
  try{
    emit(d,plans);
    const generated=fs.readFileSync(path.join(d,"NativeStarterSpeciesTail.java"),"utf8").replace(/^package[^\n]*\n/,"");
    fs.writeFileSync(path.join(d,"Probe.java"),`
class Probe {
  public static void main(String[] args){
    int[][] sets={${plans.map(p=>"{"+[...p.links,...p.rows.flatMap(x=>[x.id,x.row,x.v])].join(",")+"}").join(",")}};
    for(int k=0;k<sets.length;k++)for(int row=0;row<3;row++)for(int fail=0;fail<7;fail++){
      Game g=new Game();int[] v=sets[k];boolean friendship=k%2==0;
      int[] off=friendship?new int[]{28,92,144,188}:new int[]{60,112,156};
      for(int i=0;i<off.length;i++)g.st[off[i]/4]=v[i];
      int j=off.length+row*3,address=v[j+1]+(friendship?18:23);
      g.R[1]=v[j];g.R[10]=0x20;g.R[13]=0x03007e00;g.st[11]=v[j]<<16;g.expected=address;
      switch(fail){case 1:address++;break;case 2:g.R[1]=g.st[11]=0;break;case 3:g.R[13]++;break;
      case 4:g.st[off[off.length-1]/4]^=2;break;case 5:g.miss=off[0];break;
      case 6:if(friendship)g.R[10]=0x21;else g.st[off[0]/4]^=2;break;}
      int got=k==0?NativeStarterSpeciesTail.read0(g,address):k==1?NativeStarterSpeciesTail.read1(g,address):
        k==2?NativeStarterSpeciesTail.read2(g,address):NativeStarterSpeciesTail.read3(g,address);
      if(fail==0?(got!=v[j+2]+100||g.n!=1||g.f!=0):(got!=99||g.n!=0||g.f!=1))throw new AssertionError();
    }
  }
}
class Game {
  int[] R=new int[16],st=new int[48];int n,f,miss=-1,expected;
  int rb(int at){f++;return 99;}
  int readProvedCartByte(int at,int backing){if(at!=expected)throw new AssertionError();n++;return backing+100;}
  boolean copyStackWordAvailable(int off){return off!=miss;}
  int copyStackWord(int off){return st[off/4];}
}
`+generated);
    require("child_process").execFileSync("java",[path.join(d,"Probe.java")],{stdio:"inherit"});
  }finally{fs.rmSync(d,{recursive:true,force:true});}
}
console.log("native species friendship/ability: 20 structural controls"+(process.argv.includes("--jvm")?", 84 JVM controls":""));
