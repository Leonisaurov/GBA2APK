"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {spawnSync,execFileSync}=require("node:child_process");
const {readDetachedDispatch}=require("../check-detached-dispatch-delta.js");
const {compareAdditiveJavaRetention}=require("../check-additive-java-retention.js");
const BASE=0x08000000,root=path.resolve(__dirname,"../.."),
    tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-closed-thumb-cli-")),file=path.join(root,"tools/recompiler.js");

function fixture(i){
    const rom=Buffer.alloc(0xa00,0xff);
    const entry=i?0x2a8:0xc0, start=i?0x792:0x140, dest=i?0x4aa:0x452, site=start+(i?0x36:0x20),
        resume=site+4,pool=i?entry-0x18:entry+8,reg=i?7:3;
    const w=(off,n)=>rom.writeUInt32LE(n>>>0,off),h=(off,n)=>rom.writeUInt16LE(n,off);
    w(0,0xea000000|((entry-8)>>2));rom[0xb2]=0x96;
    const delta=pool-entry-8;
    w(entry,(delta<0?0xe51f0000:0xe59f0000)|(reg<<12)|Math.abs(delta));
    w(entry+4,0xe12fff10|reg);w(pool,(BASE+start)|1);
    h(start,(i?0xd000:0xd100)|((resume-start-4)>>1&255)); // Independent taken path to resume.
    h(start+2,0xe000|((site-start-6)>>1&2047));
    const gap=dest-site-4;
    h(site,0xf000|(gap>>12&2047));h(site+2,0xf800|(gap>>1&2047));
    h(resume,0xe7fe);h(dest,0x4770);

    return {rom,entry:BASE+entry,origin:BASE+start+1,source:BASE+site+1,site:BASE+site,target:BASE+dest+1,
        link:BASE+resume+1,pool:BASE+pool};
}
function jvm(f,out,i){
    const runtime=path.join(root,"java/src/com/gba2apk/game"),source=path.join(tmp,"Probe"+i+".java"),
        classes=path.join(tmp,"classes"+i),tool=name=>process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin",name):name;
    const javaFiles=dir=>fs.readdirSync(dir).filter(n=>n.endsWith(".java")).map(n=>path.join(dir,n));
    fs.writeFileSync(source,`
package com.gba2apk.game;
class Probe${i} {
  static void step(Game g,int key,int after,int cpsr) {
    if(Program.run(g,key)<=0 || g.R[15]!=after || g.CPSR!=cpsr)
      throw new AssertionError("dispatch/PC/CPSR at "+Integer.toHexString(key));
  }
  public static void main(String[] args) {
    if(!Program.NO_CARTRIDGE) throw new AssertionError("cartridge retained");
    for(int take=0;take<2;take++) {
      Game g=new Game(new byte[0]); int flags=0xa0000000;
      if(take==${i}) flags|=0x40000000;
      g.CPSR=flags|0x1f; g.R[14]=0x07654321; g.R[0]=0x76543210;
      step(g,${f.entry},${f.origin-1},flags|0x3f);
      step(g,${f.origin},take==1?${f.link-1}:${f.source-1},flags|0x3f);
      if(take==0) {
        step(g,${f.source},${f.target-1},flags|0x3f);
        if(g.R[14]!=${f.link}) throw new AssertionError("BL LR");
        step(g,${f.target},${f.link-1},flags|0x3f);
      }
      step(g,${f.link},${f.link-1},flags|0x3f);
      if(g.R[14]!=(take==0?${f.link}:0x07654321) || g.R[0]!=0x76543210)
        throw new AssertionError("return control/register state");
    }
  }
}
`);
    execFileSync(tool("javac"),["-J-Xmx320m","-J-XX:ActiveProcessorCount=1","--release","8","-d",classes,
        ...javaFiles(out),...javaFiles(runtime),source],{stdio:"pipe"});
    execFileSync(tool("java"),["-Xmx96m","-cp",classes,"com.gba2apk.game.Probe"+i],{stdio:"pipe"});
}
function run(image,cap,base,audit,...args){
    return spawnSync(process.execPath,[file,image,String(cap),"--java-dir",base,"--audit",audit,
        "--no-cartridge","--profile",path.join(root,"tools/profile-empty.json"),...args],{encoding:"utf8"});
}
function success(r){assert.equal(r.status,0,r.stderr||r.stdout);}
function sameDir(a,b){
    const files=fs.readdirSync(a).sort();
    assert.deepEqual(fs.readdirSync(b).sort(),files);
    for(const name of files)assert.deepEqual(fs.readFileSync(path.join(a,name)),fs.readFileSync(path.join(b,name)),name);
}
const flag="--closed-thumb-startup-recovery";
try{
    for(const i of [0,1]){
        const f=fixture(i),stem=path.join(tmp,"case"+i),image=stem+".gba",baseline=stem+"-base",
            low=stem+"-low",candidate=stem+"-candidate",high=stem+"-high",audit=stem+"-cli.json";
        fs.writeFileSync(image,f.rom);
        success(run(image,4,low,stem+"-low.json"));
        success(run(image,64,high,stem+"-high.json"));
        success(run(image,4,baseline,audit,flag,candidate));
        const report=JSON.parse(fs.readFileSync(audit)).closedThumbStartupRecovery;
        assert.deepEqual(report,{status:"verified-exact-addition",reason:null,added:1,key:f.target,source:f.source,site:f.site});
        sameDir(low,baseline);sameDir(high,candidate);
        const before=readDetachedDispatch(baseline),after=readDetachedDispatch(candidate);
        assert(!before.keys.has(f.target)&&after.keys.has(f.target));
        assert.equal(before.keys.size,4);
        assert(compareAdditiveJavaRetention(baseline,candidate).additive);
        if(process.argv.includes("--jvm"))jvm(f,candidate,i);

        // Uncovered bytes cannot trigger broad or speculative recovery.
        f.rom.writeUInt8(0x55,0x900);fs.writeFileSync(image,f.rom);
        const refusal=stem+"-refusal",refAudit=refusal+".json",refCand=stem+"-refused",plain=stem+"-plain";
        success(run(image,4,plain,plain+".json"));
        success(run(image,4,refusal,refAudit,flag,refCand));
        assert.deepEqual(JSON.parse(fs.readFileSync(refAudit)).closedThumbStartupRecovery,
            {status:"baseline-retained",reason:"unclassified-payload",added:0});
        assert(!fs.existsSync(refCand));sameDir(plain,refusal);

        // Invalid destinations and incompatible switches fail before emission.
        for(const [dest,extra] of [[candidate,[]],[stem+"-missing",["--bios-visual"]],
                                  [stem+"-missing",["--profile",image]]]){
            const bad=stem+"-bad";
            const r=run(image,4,bad,bad+".json",flag,dest,...extra);
            assert.notEqual(r.status,0);
            assert(!fs.existsSync(bad));
        }
    }
    console.log("PASS experimental closed Thumb CLI: two ordinary cap deferrals, exact stock outputs, retained baseline and refusal controls");
}finally{fs.rmSync(tmp,{force:true,recursive:true});}
