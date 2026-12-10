"use strict";
const assert=require("assert"),fs=require("fs"),os=require("os"),path=require("path");
const {prepare,emit}=require("../portrait-cleanup");
const ROM=0x08000000;
function fixture(shift){
    const rom=Buffer.alloc(0x2000),a=n=>ROM+n+shift,h=(n,v)=>rom.writeUInt16LE(v,n+shift),
        w=(n,v)=>rom.writeUInt32LE(v>>>0,n+shift);
    const seq=(p,ops)=>ops.forEach((op,j)=>{if(op!==null)h(p+2*j,op);});
    const bl=(p,d)=>{const x=d-p-4;h(p,0xf000|x>>12&2047);h(p+2,0xf800|x>>1&2047);};
    const lit=(p,r,pool,v)=>{const k=(a(pool)-((a(p)+4)&~3))/4;assert(Number.isInteger(k)&&k>=0&&k<=255);h(p,0x4800|r<<8|k);w(pool,v);};
    const arena=0x0203a960+shift,t=0x520,b=0x620,cw=0x720,c=0x900,f=0xaa0,i=0x830,src=0xc00,wrapper=0x410,hide=0x450;
    seq(wrapper,[0xb510,0x1c04,null,null,0x1c01,0x2900,0xd004,0x1c20]);bl(wrapper+4,hide);
    seq(hide,[0xb500]);lit(hide+2,0,hide+52,a(t)|1);
    const base=0xf00, offset=0x480, opcode=0x23;
    h(offset,opcode);w(base+4*opcode,a(wrapper)|1);
    seq(t+40,[0x2802,0xd002,0x2803,0xd011,0xe016,0x200c,0x5e21,0x0108,0x1840,0x0080,null,0x1840,0x7b21]);
    bl(t+66,b);seq(t+70,[0x8920,0x3001,0x8120,0xe008]);seq(b,[0xb530,0x1c04,0x0609,0x0e0d]);
    seq(b+12,[0x7860,0x0780,0x2800,0xd004,0x78e0,0x0680,0x0ec0]);seq(b+30,[0x1c28]);bl(b+32,cw);
    seq(b+36,[0xbc30,0xbc01,0x4700]);seq(cw,[0xb500,0x0400,0x0c00,null,null,0x0400,0x0c00,0xbc02,0x4708]);bl(cw+6,c);
    seq(c,[0xb5f0,0x4647,0xb480,0x0400,0x0c04,0x2200,null,0x7a81,0x1c03,0x42a1,0xd00c,0x1c19,0x1c50,0x0600,0x0e02,0x2a07,0xd806,0x0050,0x1880,0x0080,0x1840,0x7a80,0x42a0,0xd1f3,0x2a08,0xd105]);
    seq(c+64,[0x0050,0x1880,0x0080,0x18c5,0x6829,0x4688,0x1d19,0x1840,0x6807,0x8929]);
    seq(c+128,[0x4640,null,null,0x1c38,null,null,0x1c29,null,0xc81c,0xc11c,0x2000,0xbc08,0x4698,0xbcf0,0xbc02,0x4708]);
    lit(c+12,0,c+56,arena);lit(c+142,0,c+168,a(src));bl(c+130,f);bl(c+136,f);
    seq(f,[0xb500,0x1c01,null,0x6800,null,null,0xbc01,0x4700]);lit(f+4,0,f+16,0x03000a38);bl(f+8,f+24);
    seq(f+24,[0xb5f0,0x2900,0xd10a]);seq(f+24+0xb6,[0x68a0,0x6841,0x3110,0x6862,0x1889,0x6041,0xbcf0,0xbc01,0x4700]);
    seq(i,[0xb5f0,null,null,0x2207,0x1c19,0x1c20,0xc8e0,0xc1e0,0x330c,0x3a01,0x2a00,0xdaf7,0x2000,0xbcf0,0xbc02,0x4708]);
    lit(i+2,4,i+32,a(src));lit(i+4,3,i+36,arena);w(src+12,0x12345678);
    const record={kind:"hide-starter-portrait",offset:a(offset),target:a(wrapper)|1,opcode};
    const receipt={answer:0,base:a(base),end:a(base+256),task:a(t)|1,offset:a(offset),records:[record],targets:[a(t)|1,a(wrapper)|1]};
    return {rom,receipt,ea:a(c+144),source:a(src),arena,lr:a(f+12)|1,oldLr:a(c+140)|1,mut:[wrapper,hide+2,t+40,b+12,cw+6,c+12,c+30,c+64,c+130,c+136,c+144,c+146,i+6,i+16,i+36,f+24,f+24+0xc6,src,base+4*opcode].map(x=>x+shift)};
}
const fixtures=[fixture(0),fixture(0x200)];
for(const x of fixtures){
    const {plans,sites}=prepare(x.rom,[x.receipt,{...x.receipt,answer:1}]);assert.equal(plans.length,1);
    assert.equal(sites.get(x.ea),"NativePortraitCleanup.copy0(g)");assert.equal(plans[0].source,x.source);assert.equal(plans[0].arena,x.arena);assert.equal(plans[0].links[0],x.lr);
    for(const at of x.mut){const copy=Buffer.from(x.rom);copy[at]^=1;assert.equal(prepare(copy,[x.receipt]).plans.length,0,at.toString(16));}
    assert.equal(prepare(x.rom,[x.receipt],()=>true).plans.length,0);
    assert.equal(prepare(x.rom,[{...x.receipt,answer:2}]).plans.length,0);
    x.plan=plans[0];
}
if(process.argv.includes("--jvm")){
    const d=fs.mkdtempSync(path.join(os.tmpdir(),"portrait-cleanup-jvm."));
    try{
        emit(d,fixtures.map(x=>x.plan));
        const generated=fs.readFileSync(path.join(d,"NativePortraitCleanup.java"),"utf8").replace(/^package[^\n]*\n/,"");
        fs.writeFileSync(path.join(d,"Probe.java"),`
class ProbeStart {public static void main(String[] args){Probe.main(args);}}
class Game {
  int[] R=new int[16], stack=new int[16]; int missing=-1,id=12,reads=0;
  int rb(int a){return id&255;}
  boolean copyStackWordAvailable(int o){return o!=missing;}
  int copyStackWord(int o){return stack[o/4];}
  int readProvedCartWord(int a,int fallback){if(fallback!=0||a!=R[0]+4*reads++)throw new AssertionError();return 77+a;}
}
class Probe {
 public static void main(String[] args){
  int[][] cases={${fixtures.map(({plan:p})=>"{"+[p.source,p.arena,...p.links,fixtures.find(x=>x.plan===p).oldLr].join(",")+"}").join(",")}};
  for(int k=0;k<cases.length;k++)for(int slot=0;slot<8;slot++)for(int fail=0;fail<13;fail++){
    int[] v=cases[k];Game g=new Game();int[] r=g.R;int d=v[1]+12*slot;
    r[0]=v[0];r[1]=r[5]=d;r[2]=32;r[3]=78;r[4]=12;r[14]=v[2];r[13]=0x03007dd0;g.stack[5]=v[3];g.stack[6]=v[4];g.stack[9]=v[5];
    switch(fail){case 1:r[0]+=4;break;case 2:r[1]++;break;case 3:r[5]++;break;case 4:r[14]=v[6];break;
      case 5:g.stack[5]^=2;break;case 6:g.stack[6]^=2;break;case 7:g.stack[9]^=2;break;
      case 8:g.id++;break;case 9:g.missing=24;break;case 10:r[13]++;break;
      case 11:r[1]=r[5]=v[1]+96;break;case 12:r[4]=-1;break;}
    int[] before=r.clone();boolean ok=k==0?NativePortraitCleanup.copy0(g):NativePortraitCleanup.copy1(g);
    if(fail==0){
      before[0]+=12;for(int j=0;j<3;j++)before[2+j]=77+v[0]+4*j;
      if(!ok||g.reads!=3)throw new AssertionError("missed exact linked lane");
    }else if(ok||g.reads!=0)throw new AssertionError("leak "+fail);
    if(!java.util.Arrays.equals(r,before))throw new AssertionError("wrong architectural effects");
  }
 }
}
`+generated);
        require("child_process").execFileSync("java",[path.join(d,"Probe.java")],{stdio:"inherit"});
    }finally{fs.rmSync(d,{recursive:true,force:true});}
}
console.log("portrait cleanup: two independently relocated slots, 42 structural guards"+(process.argv.includes("--jvm")?", 208 JVM controls":""));
