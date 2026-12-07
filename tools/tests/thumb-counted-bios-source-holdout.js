"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {execFileSync}=require("node:child_process");
const ROOT=path.resolve(__dirname,"../.."),B=0x08000000;
const root=fs.mkdtempSync(path.join(os.tmpdir(),"gba-counted-bios-"));
const java=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin/java"):"java";
const sources=dir=>fs.readdirSync(dir).filter(f=>f.endsWith(".java")).map(f=>path.join(dir,f));
function layout(width,second,variant){
    const rom=Buffer.alloc(0x570),boot=second?0x162:0x102,bios=boot+0x40,copy=second?0x31a:0x270,site=copy+6;
    const src=second?0x444:0x3e8,dst=second?0x02001200:0x03001e00;
    const [s,d,n,t]=second?[7,4,6,2]:[0,1,2,3];
    const h=(at,op)=>rom.writeUInt16LE(op,at),w=(at,op)=>rom.writeUInt32LE(op>>>0,at);
    const lit=(at,slot,r)=>h(at,0x4800+(r<<8)+((slot-((at+4)&~3))>>2));
    const bl=(at,to)=>{const delta=to-at-4;h(at,0xf000+((delta>>12)&2047));h(at+2,0xf800+((delta>>1)&2047));};
    w(0,0xea00002e);rom[0xb2]=0x96;
    w(0xc0,0xe59f7000);w(0xc4,0xe12fff17);w(0xc8,B+boot+1);
    if(variant==="literal")lit(boot,src,5);else h(boot,0x46c0);
    h(boot+2,0x2000);h(boot+4,0x2800);
    h(boot+6,0xd100+((bios-boot-10)>>1));bl(boot+8,copy);
    const terminal=boot+12;
    h(terminal,variant==="ingress"?0xe000+((site-terminal-4)>>1):0xe7fe);
    const pool=(bios+0x12)&~3;
    lit(bios,pool,0);lit(bios+2,pool+4,1);
    h(bios+4,variant==="no-owner"?0xdf00:0xdf14);
    h(bios+6,variant==="decode"?0xe000+((src-bios-10)>>1):0xe7fe);
    w(pool,B+src);w(pool+4,0x02002120);
    const copyPool=(copy+0x20)&~3;
    lit(copy,copyPool,second?d:s);lit(copy+2,copyPool+4,second?s:d);
    w(copyPool,second?dst:B+src);w(copyPool+4,second?B+src:dst);
    const load={1:0x7800,2:0x8800,4:0x6800}[width],iterations=8/width;
    [0x2000+(n<<8)+iterations+(variant==="extent"?1:0),load+(s<<3)+t,
     load-0x800+(d<<3)+t,0x3000+((second?d:s)<<8)+width,0x3000+((second?s:d)<<8)+width,
     0x3801+(n<<8),0xd1f9,0x4770].forEach((v,i)=>h(copy+4+2*i,v));
    const data=[0x30,3,0,0,2,second?0x99:0x83,0xaa,0x4f];
    rom.set(data,src);
    return {rom,boot,terminal,copy,site,bios,src,dst,s,d,n,data};
}
function compile(width,second,variant,flag=true){
    const f=layout(width,second,variant),dir=fs.mkdtempSync(path.join(root,"run-")),cart=path.join(dir,"fixture.gba");
    const audit=path.join(dir,"audit.json");
    fs.writeFileSync(cart,f.rom);
    execFileSync(process.execPath,[path.join(ROOT,"tools/recompiler.js"),cart,"128",
        "--java-dir",dir,"--profile",path.join(ROOT,"tools/profile-empty.json"),"--no-cartridge",
        "--bios-visual","--audit",audit,"--audit-rooted-rom-cfg",...(flag?["--typed-thumb-counted-bios-source"]:[])],{cwd:dir,stdio:"pipe"});
    const receipt=JSON.parse(fs.readFileSync(audit));
    fs.unlinkSync(cart);
    return {f,dir,row:receipt.typedCountedBiosSources?.rows.find(r=>r.entry===B+f.copy+1),receipt};
}
function live({dir,f},reject){
    fs.writeFileSync(path.join(dir,"Live.java"),`
package com.gba2apk.game;
final class Live {
  public static void main(String[] args) throws Exception {
    if(!Program.NO_CARTRIDGE)throw new AssertionError("not detached");
    Game g=new Game(new byte[0]);int dst=${f.dst},src=${B+f.src};
    for(int i=-1;i<=8;i++)g.wb(dst+i,0x6d);
    boolean refused=false;
    try{g.stepFrame(700000);}
    catch(IllegalStateException e){
      if(!e.getMessage().contains("lectura de cartucho no traducida"))throw e;
      refused=true;
    }
    if(refused!=${reject})throw new AssertionError("miss policy");
    if((g.rb(dst-1)&255)!=0x6d||(g.rb(dst+8)&255)!=0x6d)throw new AssertionError("canary");
    if(!refused){
      int[] exp={${f.data.join(",")}};
      for(int i=0;i<8;i++)if(g.rb(dst+i)!=exp[i])throw new AssertionError("lane "+i);
      if(g.R[${f.s}]!=src+8||g.R[${f.d}]!=dst+8||g.R[${f.n}]!=0||
         g.R[15]!=${B+f.terminal})throw new AssertionError("original register/return effects");
      Game alternate=new Game(new byte[0]);alternate.CPSR|=32;
      alternate.R[15]=${B+f.site};alternate.R[${f.s}]=src+0x10;
      alternate.R[${f.d}]=dst;alternate.R[${f.n}]=1;
      alternate.wb(dst,0x6d);
      boolean outside=false;
      try{alternate.stepFrame(700000);}
      catch(IllegalStateException e){
        if(!e.getMessage().contains("lectura de cartucho no traducida"))throw e;
        outside=true;
      }
      if(!outside||alternate.rb(dst)!=0x6d)throw new AssertionError("outside source admitted");
    }
  }
}`);
    const classes=path.join(dir,"classes");
    execFileSync(java,["-Xmx360m","-XX:ActiveProcessorCount=1","-m","jdk.compiler/com.sun.tools.javac.Main",
      "-source","8","-target","8","-d",classes,...sources(dir),...sources(path.join(ROOT,"java/src/com/gba2apk/game"))],{stdio:"pipe"});
    execFileSync(java,["-Xmx96m","-cp",classes,"com.gba2apk.game.Live"],{stdio:"pipe"});
}
try{
    for(const second of [false,true])for(const width of [1,2,4]){
        const out=compile(width,second,null);
        assert.equal(out.row?.status,"guarded-source-reads",JSON.stringify(out.row??out.receipt.codeDiscovery.rootedRomCfg));
        assert.equal(out.row.owner,B+out.f.bios+5);
        if(process.argv.includes("--jvm"))live(out,false);
    }
    for(const [variant,reason] of [["no-owner","missing-independent-owner"],["extent","missing-independent-owner"],
        ["literal","literal-overlap"],["ingress","alternate-ingress"],["decode","encoded-source-ingress"]]){
        const out=compile(4,false,variant);
        assert.equal(out.row?.status,reason,JSON.stringify(out.row));
        if(process.argv.includes("--jvm")&&variant==="no-owner")live(out,true);
    }
    const baseline=compile(4,true,null,false);
    assert.equal(baseline.receipt.typedCountedBiosSources,undefined);
    if(process.argv.includes("--jvm"))live(baseline,true);
    console.log("PASS stock counted Thumb BIOS-source bridge, 6 exact layouts and five admission refusals");
}finally{fs.rmSync(root,{recursive:true,force:true});}
