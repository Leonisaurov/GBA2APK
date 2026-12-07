"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {execFileSync}=require("node:child_process");
const project=path.resolve(__dirname,"../.."), B=0x08000000;
const java=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin/java"):"java";
const files=d=>fs.readdirSync(d).filter(f=>f.endsWith(".java")).map(f=>path.join(d,f));
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-rooted-desc-bios-"));
function fixture(second,indexed,change){
    const rom=Buffer.alloc(0x600),boot=second?0xf0:0xc0,p=second?0x212:0x160,pool=boot+32;
    const data=second?0x384:0x280,fill=(second?0xf74b91a6:0xf7cc975a)>>>0;
    const arm=second?5:7,base=second?6:3,d=second?5:4,index=second?1:2;
    const dst=second?0x03000400:0x02001000,count=second?16:8;
    const w=(p,v)=>rom.writeUInt32LE(v>>>0,p),h=(p,v)=>rom.writeUInt16LE(v,p);
    const armLdr=(at,to,r)=>w(at,0xe59f0000|(r<<12)|(to-at-8));
    const thumbPc=(at,to,r,op)=>h(at,op|(r<<8)|((to-((at+4)&~3))>>2));
    w(0,0xea000000|((boot-8)>>2));rom[0xb2]=0x96;
    armLdr(boot,pool,arm);w(boot+4,0xe1a0e00f);w(boot+8,0xe12fff10|arm);
    w(pool,B+p+1);
    const argumentsByReg=[B+data,dst,change==="not-fill"?count:0x01000000|count];
    for(const [i,r] of (second?[2,0,1]:[0,1,2]).entries()){
        armLdr(boot+12+4*i,pool+4+4*r,r);w(pool+4+4*r,argumentsByReg[r]);
    }
    if(change==="absent-owner")w(boot+24,0xe1a00000);
    else w(boot+24,0xef0c0000);
    const terminal=boot+28;
    w(terminal,change==="source-ingress"?0xea000000|((data-terminal-8)>>2):
        change==="load-ingress"?0xe59ff004:0xeafffffe);
    if(change==="load-ingress")w(terminal+12,B+p+3);
    const off=change==="neighbor"?4:indexed?2:0,at=p+(indexed?4:2);
    if(indexed){
        thumbPc(p,p+0x16,base,0x4800);w(((p+4)&~3)+(((p+0x16-((p+4)&~3))>>2)*4),B+data);
        h(p+2,0x2000|(index<<8)|off);h(at,0x5a00|(index<<6)|(base<<3)|d);
    }else{
        thumbPc(p,data,base,0xa000);h(at,0x6800|((off/4)<<6)|(base<<3)|d);
    }
    h(at+2,change==="wrong-return"?0x4700:0x4770);w(data,fill);
    return {rom,boot,at,d,off,data,dst,count,fill,width:indexed?2:4,terminal};
}
function compile(f,mode){
    const dir=fs.mkdtempSync(path.join(tmp,"run-")),rom=path.join(dir,"in.gba"),audit=path.join(dir,"audit.json");
    fs.writeFileSync(rom,f.rom);
    execFileSync(process.execPath,[path.join(project,"tools/recompiler.js"),rom,"128","--java-dir",dir,
        "--profile",path.join(project,"tools/profile-empty.json"),"--no-cartridge","--bios-visual",
        "--audit",audit,...(mode?["--typed-thumb-rooted-descriptor"]:[])],{stdio:"pipe"});
    fs.unlinkSync(rom);
    return {dir,row:JSON.parse(fs.readFileSync(audit)).typedThumbRootedDescriptor};
}
function replay(f,dir,reject){
    const expected=f.width===4?f.fill:(f.fill>>>(8*f.off))&65535;
    fs.writeFileSync(path.join(dir,"Verify.java"),`
package com.gba2apk.game;
public final class Verify {
  public static void main(String[] args) {
    Game g=new Game(new byte[0]);
    int d=${f.dst}, len=${4*f.count};
    for(int i=-1;i<=len;i++)g.wb(d+i,0x6d);
    boolean refused=false;
    try {g.stepFrame(700000);} catch(IllegalStateException e) {
      if(!e.getMessage().contains("lectura de cartucho no traducida"))throw e;
      refused=true;
    }
    if(refused!=${reject})throw new AssertionError("miss policy");
    if(g.rb(d-1)!=0x6d||g.rb(d+len)!=0x6d)throw new AssertionError("fill canary");
    if(!refused){
      if(g.R[${f.d}]!=(int)${expected}L||g.R[15]!=${B+f.terminal})
        throw new AssertionError("descriptor or return");
      for(int i=0;i<len;i++)if(g.rb(d+i)!=(int)((${f.fill}L>>>(8*(i&3)))&255))
        throw new AssertionError("original BIOS owner lane");
    }
  }
}`);
    const classes=path.join(dir,"classes");
    execFileSync(java,["-Xmx360m","-XX:ActiveProcessorCount=1","-m","jdk.compiler/com.sun.tools.javac.Main",
        "-source","8","-target","8","-d",classes,...files(dir),...files(path.join(project,"java/src/com/gba2apk/game"))],{stdio:"pipe"});
    execFileSync(java,["-Xmx96m","-cp",classes,"com.gba2apk.game.Verify"],{stdio:"pipe"});
}
try{
    const jvm=process.argv.includes("--jvm");
    for(const second of [false,true])for(const indexed of [false,true]){
        const f=fixture(second,indexed),candidate=compile(f,true),before=compile(f,false);
        assert.equal(candidate.row?.status,"guarded-descriptor-cell",JSON.stringify({second,indexed,...candidate.row}));
        assert.equal(candidate.row.address,B+f.data+f.off);
        assert.equal(candidate.row.key,B+f.at+1);
        assert.equal(candidate.row.width,f.width);
        assert.equal(candidate.row.admission,false);
        assert.equal(before.row,undefined);
        const read=r=>files(r.dir).filter(x=>/JavaBlock\d+\.java$/.test(x)).map(f=>fs.readFileSync(f,"utf8")).join("\n");
        assert.notEqual(read(before),read(candidate));
        assert.match(read(candidate),/g\.readProvedCart(?:Word|Half)\(/);
        assert.equal(fs.readFileSync(path.join(candidate.dir,"Program.java"),"utf8"),
            fs.readFileSync(path.join(before.dir,"Program.java"),"utf8"));
        if(jvm)replay(f,candidate.dir,false);
        if(jvm&&!second&&!indexed)replay(f,before.dir,true);
    }
    for(const variant of ["not-fill","absent-owner","source-ingress","load-ingress","neighbor","wrong-return"]){
        const f=fixture(false,false,variant);
        assert.equal(compile(f,true).row?.status,"indeterminate",variant);
    }
    console.log("PASS bounded stock descriptor bridge: four original loader layouts, six owner/ingress/width rejections");
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
