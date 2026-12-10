"use strict";
const assert=require("assert"),fs=require("fs"),os=require("os"),path=require("path"),ROM=0x08000000;
const {prepare,emit}=require("../starter-national-dex");
function fixture(shift){
    const rom=Buffer.alloc(0x4000),a=n=>ROM+n+shift,h=(n,v)=>rom.writeUInt16LE(v,n+shift),w=(n,v)=>rom.writeUInt32LE(v,n+shift);
    const seq=(p,x)=>x.forEach((op,i)=>{if(op!==null)h(p+2*i,op);});
    const bl=(p,d)=>{const x=d-p-4;h(p,0xf000|x>>12&2047);h(p+2,0xf800|x>>1&2047);};
    const lit=(p,r,d,v)=>{const x=(a(d)-((a(p)+4)&~3))/4;assert(Number.isInteger(x)&&x>=0&&x<=255);h(p,0x4800|r<<8|x);w(d,v);};
    const base=0x100,offset=0x300,script=0x400,give=0x500,party=0x700,dex=0x900,flag=0xb00,flags=0xc00,
        before=0x1600,table=before+822,after=table+822,reverse=dex-0x98,opcode=10,species=[2,5,9],codes=[19,70,101];
    rom[offset+shift]=opcode;w(base+opcode*4,a(script)|1);
    bl(script+96,give);bl(give+80,party);bl(give+90,dex);bl(give+110,flag);bl(give+118,flag);
    seq(give,[0xb5f0,0x4647,0xb480,0xb085,0x1c06,0x1c0c,0x1c15,0x0436,0x0c36]);seq(give+84,[0x0600,0x0e04,0x1c30]);
    seq(give+94,[0x0400,0x0c05,0x2c01,0xdc09,0x2c00,0xdb07,0x1c28,0x2102]);seq(give+114,[0x1c28,0x2103]);
    seq(flag,[0xb500,0x0400,0x0c00,0x0609,0x0e09,0x2200,null,null,0x0600,0x1600,0xbc02,0x4708]);bl(flag+12,flags);
    seq(flags,[0xb5f0,0x0400,0x0c03,0x0609,0x0e0d,0x1c2f,0x0612,0x2a00,0xd003,0x1c18]);bl(flags+20,dex);
    seq(flags+24,[0x1c03,0x1e58,0x0400,0x0c03,0x0cc0,0x0600,0x0e04,0x2007,0x4003]);seq(flags+68,[0x2f02,0xd037,0x2f03,0xd051]);
    for(const [p,bank] of [[dex,table],[dex+36,before],[dex+72,after]]){
        seq(p,[0xb500,0x0400,0x0c01,0x2900,0xd008,null,0x3901,0x0049,0x1809,0x8808,0xe003]);lit(p+10,0,p+24,a(bank));
        seq(p+28,[0x2000,0xbc02,0x4708]);
    }
    seq(reverse,[0xb510,0x0400,0x0c02,0x2a00,0xd01c,0x2100,null,0x8818,0x4290,0xd00b,0x24cd,0x0064,
        0x1c48,0x0400,0x0c01,0x42a1,0xd804,0x0048,0x18c0,0x8800,0x4290,0xd1f5,null,0x4281,0xd008]);
    lit(reverse+12,3,reverse+60,a(table));lit(reverse+44,0,reverse+64,411);
    species.forEach((id,i)=>h(table+2*(id-1),codes[i]));
    return {rom,receipt:{kind:"starter-give-native",base:a(base),end:a(base+128),offset:a(offset),species,
        records:[{kind:"give-native-party-creature",offset:a(offset),target:a(script)|1,opcode}],
        native:{give:a(give),party:a(party),dex:a(dex),flagDex:a(flag)}},
        mut:[offset,script+96,give+80,give+110,flags+20,dex+16,dex+18,dex+24,dex+36+24,dex+72+24,reverse+12,reverse+20,reverse+64]
            .map(x=>x+shift),alias:table+shift,site:a(dex+18),table:a(table)};
}
const fixtures=[fixture(0),fixture(0x400)];
// Thumb code relocates by multiples of four for its word-aligned literal pools.
for(const f of fixtures){
    const {plans,sites}=prepare(f.rom,[f.receipt,f.receipt]);assert.equal(plans.length,1);
    f.plan=plans[0];assert.equal(f.plan.table,f.table);assert.equal(plans[0].count,411);
    assert.equal(sites.get(f.site),"R[0]=NativeStarterNationalDex.read0(g,R[1]);");
    for(const at of f.mut){const bad=Buffer.from(f.rom);bad[at]^=1;assert.equal(prepare(bad,[f.receipt]).plans.length,0,at.toString(16));}
    const bad=Buffer.from(f.rom);bad.writeUInt16LE(19,f.alias);
    assert.equal(prepare(bad,[f.receipt]).plans.length,0);
    assert.equal(prepare(f.rom,[f.receipt],()=>true).plans.length,0);
    assert.equal(prepare(f.rom,[{...f.receipt,species:[2,5,412]}]).plans.length,0);
}
if(process.argv.includes("--jvm")){
    const d=fs.mkdtempSync(path.join(os.tmpdir(),"starter-national-dex-jvm."));
    try{
        emit(d,fixtures.map(f=>f.plan));
        const generated=fs.readFileSync(path.join(d,"NativeStarterNationalDex.java"),"utf8").replace(/^package[^\n]*\n/,"");
        fs.writeFileSync(path.join(d,"Probe.java"),`
class Probe {
  public static void main(String[] args){
    int[][] sets={${fixtures.map(({plan:p})=>"{"+[p.table,...p.links,...p.rows.flatMap(q=>[q.id,q.at,q.index])].join(",")+"}").join(",")}};
    for(int k=0;k<sets.length;k++)for(int row=0;row<3;row++)for(int fail=0;fail<9;fail++){
      Game g=new Game();int[] v=sets[k];int j=3+row*3,a=v[j+1];g.R[0]=v[0];g.R[6]=v[j];g.R[13]=0x03007e00;
      g.R[4]=row%2;g.st[0]=v[1];g.st[11]=v[2];g.expected=a;
      switch(fail){case 1:a++;break;case 2:g.R[6]++;break;case 3:g.R[13]++;break;case 4:g.R[4]=2;break;
        case 5:g.R[0]+=2;break;case 6:g.st[0]^=2;break;case 7:g.st[11]^=2;break;case 8:g.miss=44;break;}
      int got=k==0?NativeStarterNationalDex.read0(g,a):NativeStarterNationalDex.read1(g,a);
      if(fail==0?(got!=v[j+2]+100||g.n!=1||g.f!=0):(got!=99||g.n!=0||g.f!=1))throw new AssertionError();
    }
  }
}
class Game {
  int[] R=new int[16],st=new int[12];int n,f,miss=-1,expected;
  int ldrh(int a){f++;return 99;}
  int readProvedCartHalf(int a,int backing){if(a!=expected)throw new AssertionError();n++;return backing+100;}
  boolean copyStackWordAvailable(int off){return off!=miss;}
  int copyStackWord(int off){return st[off/4];}
}
`+generated);
        require("child_process").execFileSync("java",[path.join(d,"Probe.java")],{stdio:"inherit"});
    }finally{fs.rmSync(d,{recursive:true,force:true});}
}
console.log("national dex native mapper: 32 structural controls"+(process.argv.includes("--jvm")?", 54 JVM controls":""));
