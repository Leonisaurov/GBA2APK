"use strict";
const fs=require("node:fs"),path=require("node:path"),os=require("node:os"),
    assert=require("node:assert/strict"),{execFileSync,spawnSync}=require("node:child_process");
const root=path.resolve(__dirname,"../.."),tools=path.join(root,"tools");
const dir=fs.mkdtempSync(path.join(os.tmpdir(),"gba-fastset-wram-"));
const gamePath=path.join(root,"java","src","com","gba2apk","game");
const runtime=fs.readdirSync(gamePath).filter(x=>x.endsWith(".java")).map(x=>path.join(gamePath,x));
const javac=spawnSync("javac",["-version"]).status===0?["javac","--release","8"]:
    ["java","-m","jdk.compiler/com.sun.tools.javac.Main","-source","8","-target","8"];
const typedCopy=process.argv[2]==="--expect-lowered";
assert.ok(process.argv.length===2||(process.argv.length===3&&typedCopy),"usage: node tools/tests/cpufastset-wram-copy-diagnostic.js [--expect-lowered]");
const probe=path.join(dir,"Check.java");
try{
fs.writeFileSync(probe,`package com.gba2apk.game;

public final class Check {
    static void check(boolean okay,String label){if(!okay)throw new AssertionError(label);}
    public static void main(String[] args)throws Exception {
        boolean thumb=Boolean.parseBoolean(args[0]);
        int words=Integer.parseInt(args[1]);
        boolean shouldRefuse=Program.NO_CARTRIDGE&&!Boolean.parseBoolean(args[3]);
        int src=words==8?0x08000340:0x080004c0;
        int dest=(words==8?0x02000000:0x03000000)+0x84;
        int entry=Program.ENTRY;
        int resume=thumb?entry+16:entry;
        Game game=new Game(Program.NO_CARTRIDGE?new byte[0]:java.nio.file.Files.readAllBytes(java.nio.file.Paths.get(args[2])));
        for(int i=-1;i<=words;i++)game.ww(dest+4*i,0xe183659b);
        game.R[3]=0x74732201;
        if(thumb)check(Program.run(game,entry)!=0&&(game.CPSR&Game.CPSR_T)!=0,"ARM to Thumb entry");
        int priorR3=game.R[3];
        try{
            check(Program.run(game,resume| (thumb?1:0))!=0,"dispatch");
            check(!shouldRefuse,"detached unexpectedly supported");
        } catch(IllegalStateException e){
            check(shouldRefuse,"unexpected CPU fault "+e.getMessage());
            check(e.getMessage().startsWith("lectura de cartucho no traducida: 0x"+Integer.toHexString(src)+" "),"unexpected detached fault "+e.getMessage());
        }
        for(int i=-1;i<=words;i++){
            int expected=shouldRefuse||i<0||i>=words?0xe183659b:0x9173510f^((i+1)*0x12572b9d);
            check(game.rw(dest+4*i)==expected,"word "+i);
        }
        check(game.R[0]==src&&game.R[1]==dest&&game.R[2]==words&&game.R[3]==priorR3,"R0 through R3");
        System.out.println(args[0]+" "+words+" "+(shouldRefuse?"detached refused before writing":(Program.NO_CARTRIDGE?"detached":"attached")+" exact bytes and guards"));
    }
}
`);
for(const thumb of [false,true])for(const words of [8,16]){
  const s=words===8?0x340:0x4c0, p=words===8?0x200:0x2c0,lit=p+0x30;
  const dst=(words===8?0x02000000:0x03000000)+0x84;
  const id=(thumb?"thumb":"arm")+"-"+words;
  const r=Buffer.alloc(0x600);
  const w=(off,n)=>r.writeUInt32LE(n>>>0,off), h=(off,n)=>r.writeUInt16LE(n,off);
  w(0,0xea000000|((p-8)>>>2));r[0xb2]=0x96;
  const start=thumb?p+16:p, order=words===8?[0,1,2]:[2,0,1];
  [0x08000000+s,dst,words].forEach((n,i)=>w(lit+i*4,n));
  if(thumb){
    w(p,0xe59f3000);w(p+4,0xe12fff13);w(p+8,0x08000001+start);
    order.forEach((reg,i)=>{const a=start+i*2;h(a,0x4800|(reg<<8)|((lit+reg*4-((a+4)&~3))>>>2));});
    h(start+6,0xdf0c);h(start+8,0xe7fe);
  }else{
    order.forEach((reg,i)=>{const a=start+i*4;w(a,0xe59f0000|(reg<<12)|(lit+reg*4-a-8));});
    w(start+12,0xef0c0000);w(start+16,0xeafffffe);
  }
  for(let i=0;i<words;i++)w(s+i*4,(0x9173510f^Math.imul(i+1,0x12572b9d))>>>0);
  const file=path.join(dir,id+".gba");fs.writeFileSync(file,r);
  if(typedCopy&&words===8){
    // Keep fallback byte-for-byte when static authority is absent or the
    // block budget stops before reaching the Thumb call.
    const make=(id,bytes,cap,expected)=>{
      const input=path.join(dir,id+".gba");
      fs.writeFileSync(input,bytes);
      const emit=(name,extra)=>{
        const out=path.join(dir,id+name),audit=out+".json";
        execFileSync(process.execPath,[path.join(tools,"recompiler.js"),input,String(cap),
          "--java-dir",out,"--no-cartridge","--profile",path.join(tools,"profile-empty.json"),
          "--audit",audit,...extra],{stdio:"pipe"});
        return {out,report:JSON.parse(fs.readFileSync(audit,"utf8"))};
      };
      const clean=emit("-base",[]),trial=emit("-trial",["--typed-rooted-bios-fastset-copy"]);
      assert.equal(trial.report.typedRootedBiosFastSetCopy.reason,expected);
      assert.equal(trial.report.typedRootedBiosFastSetCopy.status,"indeterminate");
      const list=o=>fs.readdirSync(o).sort();
      assert.deepEqual(list(trial.out),list(clean.out));
      for(const name of list(clean.out))
        assert.deepEqual(fs.readFileSync(path.join(trial.out,name)),fs.readFileSync(path.join(clean.out,name)),name);
    };
    const opaque=Buffer.from(r);
    if(thumb)opaque.writeUInt16LE(0x2301,start+8); // valid MOVS outside the closed startup model's loop
    else opaque.writeUInt32LE(0xe3a03001,start+16); // valid MOV outside the model
    const resume=start+(thumb?10:20);
    if(thumb)opaque.writeUInt16LE(0x4770,resume); // unknown LR is not a proved return edge
    else opaque.writeUInt32LE(0xe12fff1e,resume);
    make(id+"-opaque",opaque,48,thumb?"unsupported-thumb-flow":"unsupported-arm-flow");
    if(thumb)make(id+"-budget",r,1,"no-emitted-copy");
  }
  for(const detached of [false,true]){
    const out=path.join(dir,id+(detached?"-detached":"-attached"));
    const audit=out+".json", classes=out+"-classes";
    execFileSync(process.execPath,[path.join(tools,"recompiler.js"),file,"48","--java-dir",out,
        "--profile",path.join(tools,"profile-empty.json"),...(detached?[
            "--no-cartridge","--bios-visual","--audit",audit,"--audit-rooted-rom-cfg",
            ...(typedCopy?["--typed-rooted-bios-fastset-copy"]:[])
        ]:[])],{stdio:"pipe"});
    if(detached&&!typedCopy){
      const report=JSON.parse(fs.readFileSync(audit,"utf8")).codeDiscovery.rootedRomCfg;
      const swikey=0x08000000+start+(thumb?7:12);
      assert.equal(report.status,"indeterminate");
      assert.deepEqual(report.unresolvedExamples,[{key:swikey,reason:"unsupported-rooted-transfer",from:swikey}]);
    }
    if(detached&&typedCopy){
      const report=JSON.parse(fs.readFileSync(audit,"utf8")).typedRootedBiosFastSetCopy;
      const site=0x08000000+start+(thumb?7:12);
      assert.equal(report.status,"lowered",JSON.stringify(report));
      assert.deepEqual(report.sites,[{site,source:0x08000000+s,destination:dst,words}]);
      assert.ok(fs.existsSync(path.join(out,"RootedFastSetCopy.java")));
      fs.unlinkSync(file); // no cartridge can be loaded in the detached JVM
    }
    fs.mkdirSync(classes);
    const generated=fs.readdirSync(out).filter(x=>x.endsWith(".java")).map(x=>path.join(out,x));
    execFileSync(javac[0],[...javac.slice(1),"-d",classes,...runtime,...generated,probe],{stdio:"pipe"});
    const line=execFileSync("java",["-cp",classes,"com.gba2apk.game.Check",String(thumb),String(words),file,String(typedCopy)],{encoding:"utf8"}).trim();
    console.log(id,line);
  }
}
}finally{fs.rmSync(dir,{recursive:true,force:true});}
