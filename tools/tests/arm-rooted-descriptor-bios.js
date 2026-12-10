"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {execFileSync}=require("node:child_process");
const dir=fs.mkdtempSync(path.join(os.tmpdir(),"gba-arm-rle-descriptor-")),
    root=path.resolve(__dirname,"../.."),J=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin","java"):"java";
const files=p=>fs.readdirSync(p).filter(n=>n.endsWith(".java")).map(n=>path.join(p,n));
function fixture(second,variant=""){
    const b=Buffer.alloc(0xa00),boot=second?0x2c0:0xc0,src=second?0x4c0:0x340,
        pool=second?boot-0x40:boot+0x30,dst=second?0x03000300:0x02001800;
    const w=(p,v)=>b.writeUInt32LE(v>>>0,p);
    function ldr(p,r,data){
        const delta=data-p-8;
        w(p,(delta<0?0xe51f0000:0xe59f0000)|(r<<12)|Math.abs(delta));
    }
    const rn=second?11:7,reg=second?[8,10]:[4,6],mask=(1<<reg[0])|(1<<reg[1]);
    w(0,0xea000000|((boot-8)>>2)); b[0xb2]=0x96;
    ldr(boot,rn,pool);
    w(boot+4,(second?0xe8b00000:0xe8900000)|(rn<<16)|mask|(variant==="load-base"?1<<rn:0));
    for(const [i,r] of (second?[1,0]:[0,1]).entries())ldr(boot+8+4*i,r,pool+4+4*r);
    w(boot+16,variant==="missing-owner"?0xe1a00000:0xef140000);
    w(boot+20,variant==="source-ingress"?0xea000000|((src-boot-28)>>2):0xeafffffe);
    w(pool,0x08000000+src+(variant==="neighbor"?4:0));
    w(pool+4,0x08000000+src);w(pool+8,dst);
    const bytes=second?[0x29,0x57,0x85]:[0x31,0x73,0x9b];
    w(src,variant==="short-owner"?0x00000230:0x00000330);
    w(src+4,(variant==="short-owner"?1:2)|bytes[0]<<8|bytes[1]<<16|bytes[2]<<24);
    return {b,src,boot,rn,reg,dst,bytes,second};
}
function compile(f,enabled){
    const d=fs.mkdtempSync(path.join(dir,"case-")),rom=path.join(d,"input.gba"),audit=path.join(d,"audit.json");
    fs.writeFileSync(rom,f.b);
    execFileSync(process.execPath,[path.join(root,"tools/recompiler.js"),rom,"128","--java-dir",d,
        "--no-cartridge","--audit",audit,"--profile",path.join(root,"tools/profile-empty.json"),
        "--bios-visual",...(enabled?["--typed-arm-rooted-descriptor"]:[])],{stdio:"pipe"});
    fs.unlinkSync(rom);
    return {d, row:JSON.parse(fs.readFileSync(audit)).typedArmRootedDescriptor};
}
function jvm(f,d,refuse){
    const expected=f.b.readUInt32LE(f.src+4);
    fs.writeFileSync(path.join(d,"Check.java"),`
package com.gba2apk.game;
class Check {
  public static void main(String[] a){
    Game g=new Game(new byte[0]); int dest=${f.dst};
    for(int i=-1;i<=4;i++)g.wb(dest+i,0x43);
    boolean refused=false;
    try{g.stepFrame(700000);}catch(IllegalStateException e){
      if(!e.getMessage().contains("lectura de cartucho no traducida"))throw e;
      refused=true;
    }
    if(refused!=${refuse})throw new AssertionError("original fallback");
    if(g.rb(dest-1)!=0x43||g.rb(dest+4)!=0x43)throw new AssertionError("guard bytes");
    if(refused){if(g.rb(dest)!=0x43)throw new AssertionError("unexpected write");return;}
    if(g.R[${f.reg[0]}]!=0x330||g.R[${f.reg[1]}]!=(int)${expected}L||
       g.R[${f.rn}]!=${0x08000000+f.src+(f.second?8:0)})throw new AssertionError("descriptor/load writeback");
    int[] exp={${f.bytes.join(",")},0};
    for(int i=0;i<4;i++)if(g.rb(dest+i)!=exp[i])throw new AssertionError("independent RLE owner");
  }
}`);
    const classes=path.join(d,"classes");
    execFileSync(J,["-Xmx360m","-XX:ActiveProcessorCount=1","-m","jdk.compiler/com.sun.tools.javac.Main",
        "-source","8","-target","8","-d",classes,...files(d),...files(path.join(root,"java/src/com/gba2apk/game"))],{stdio:"pipe"});
    execFileSync(J,["-Xmx96m","-cp",classes,"com.gba2apk.game.Check"],{stdio:"pipe"});
}
try{
    for(const second of [false,true]){
        const f=fixture(second),before=compile(f,false),after=compile(f,true);
        assert.equal(after.row?.status,"guarded-arm-ldmia",JSON.stringify(after.row));
        assert.equal(after.row.bytes,8);
        assert.equal(after.row.admission,false);
        assert.equal(after.row.owner,0x08000000+f.boot+16);
        assert.equal(fs.readFileSync(path.join(before.d,"Program.java"),"utf8"),fs.readFileSync(path.join(after.d,"Program.java"),"utf8"));
        assert.notEqual(fs.readFileSync(path.join(before.d,"JavaBlock0.java"),"utf8"),fs.readFileSync(path.join(after.d,"JavaBlock0.java"),"utf8"));
        if(process.argv.includes("--jvm")){jvm(f,after.d,false);if(!second)jvm(f,before.d,true);}
    }
    for(const variant of ["missing-owner","neighbor","short-owner","source-ingress","load-base"])
        assert.equal(compile(fixture(false,variant),true).row?.status,"indeterminate",variant);
    console.log("PASS ARM RLE-owned LDMIA bridge: two reset layouts and five exact admission refusals");
}finally{fs.rmSync(dir,{recursive:true,force:true});}
