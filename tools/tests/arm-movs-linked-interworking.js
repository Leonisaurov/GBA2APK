"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {execFileSync}=require("node:child_process"),{analyze}=require("../rooted-rom-cfg");
const B=0x08000000,root=path.resolve(__dirname,"../..");
const layouts=[[0xc0,0x182,0x218,0x26c,3],[0x108,0x314,0x392,0x490,9]];
const variants=["copy","known-literal-overwrite","shift","predicated"];
function fixture([arm,call,veneer,callee,reg],variant){
    const rom=Buffer.alloc(0x620,0xff),h=(p,n)=>rom.writeUInt16LE(n&65535,p),w=(p,n)=>rom.writeUInt32LE(n>>>0,p);
    const jump=(p,to,c=14)=>w(p,(c<<28)|0x0a000000|(((to-p-8)>>2)&0xffffff));
    const thumbLit=(p,r,a)=>0x4800|(r<<8)|((a-((p+4)&~3))/4),pool=(veneer+15)&~3;
    const done=call+4,off=veneer-call-4,ret=callee+8;
    jump(0,arm);rom[0xb2]=0x96;w(arm,0xe59f0000);w(arm+4,0xe12fff10);w(arm+8,B+call+1);
    h(call,0xf000|((off>>12)&2047));h(call+2,0xf800|((off>>1)&2047));
    h(done,0x275c);h(done+2,0xdf03);h(done+4,0xe7fe);
    h(veneer,thumbLit(veneer,5,pool));h(veneer+2,0x4728);w(pool,B+callee);
    w(callee,(variant==="predicated"?0x11b0000e:0xe1b0000e)|(reg<<12)|(variant==="shift"?0xa0:0));
    if(variant==="known-literal-overwrite"){
        w(callee+4,0xe59f0004|(reg<<12));w(callee+16,B+done+1);
    }else w(callee+4,0xe1a00000);
    w(ret,0xe12fff10|reg);
    const row=(pc,t,sites)=>({key:B+pc+Number(t),lines:sites.map(p=>" /* 0x"+(B+p).toString(16)+": fixture */")});
    return {rom,reg,entry:B+arm,call:B+call+1,ret:B+ret,done:B+done+1,callee:B+callee,
        blocks:[row(arm,false,[arm,arm+4]),row(call,true,[call]),row(done,true,[done,done+2]),
            row(veneer,true,[veneer,veneer+2]),row(callee,false,[callee,callee+4,ret])]};
}
function check(r,f,v){
    assert.equal(r.admission,false);
    const links=r.linkedReturnExamples.filter(x=>x.from===f.ret),edges=r.indirectExamples.filter(x=>x.from===f.ret);
    if(v==="copy"||v==="predicated"){
        assert.deepEqual(links,[{call:f.call,from:f.ret,key:f.done,kind:"direct-bl-to-bx-copied-link"}]);
        assert.deepEqual(edges,[]);
        assert.equal(r.unresolvedExamples.some(x=>x.key===f.ret&&x.reason==="unsupported-rooted-transfer"),v==="predicated");
    }else{
        assert.deepEqual(links,[]);
        if(v==="known-literal-overwrite")assert.deepEqual(edges,[{from:f.ret,key:f.done,register:f.reg}]);
        else assert(r.unresolvedExamples.some(x=>x.key===f.callee&&x.reason==="unsupported-rooted-transfer"));
    }
}
function run(exe,args){
    try{return execFileSync(exe,args,{cwd:root,encoding:"utf8",maxBuffer:8*1024*1024,stdio:"pipe"});}
    catch(e){throw Error((e.stdout||"")+(e.stderr||"")||e.message);}
}
const tree=d=>Object.fromEntries(fs.readdirSync(d).sort().map(n=>[n,fs.readFileSync(path.join(d,n))]));
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"arm-movs-interworking-"));
let jvm=0,cli=0;
try{
    for(const [i,s] of layouts.entries())for(const v of variants){
        const f=fixture(s,v),dir=path.join(tmp,i+"-"+v),cart=path.join(dir,"input.gba"),report=path.join(dir,"audit.json"),
            out=path.join(dir,"audited"),plain=path.join(dir,"plain");
        fs.mkdirSync(dir);fs.writeFileSync(cart,f.rom);
        check(analyze(f.rom,f.entry,f.blocks),f,v);
        check(analyze(f.rom,f.entry,f.blocks,{derivedWordLoads:true,sparseInventory:true}),f,v);
        const compile=(d,extra)=>run(process.execPath,["tools/recompiler.js",cart,"96","--profile","tools/profile-empty.json",
            "--java-dir",d,"--no-cartridge",...extra]);
        compile(out,["--audit",report,"--audit-rooted-rom-cfg"]);
        check(JSON.parse(fs.readFileSync(report)).codeDiscovery.rootedRomCfg,f,v);
        compile(plain,[]);assert.deepEqual(tree(out),tree(plain));cli++;
        fs.unlinkSync(cart);
        if(!process.argv.includes("--jvm")||!["copy","known-literal-overwrite"].includes(v))continue;
        const bin=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin/java"):"java",
            src=d=>fs.readdirSync(d).filter(n=>n.endsWith(".java")).map(n=>path.join(d,n)),
            classes=path.join(dir,"classes"),probe=path.join(dir,"Probe.java");
        fs.mkdirSync(classes);fs.writeFileSync(probe,`
package com.gba2apk.game;
final class Probe{
    public static void main(String[] a){
        if(!Program.NO_CARTRIDGE)throw new AssertionError("detached policy");
        Game g=new Game(new byte[0]); final int[] seen={0,0};
        g.blockObserver=k->{if(k==${f.done}){seen[0]++;seen[1]=g.CPSR;}};
        g.stepLogicFrame(128);
        if(seen[0]!=1||(seen[1]&32)==0||g.R[7]!=0x5c||g.R[${f.reg}]!=${f.done})
            throw new AssertionError("wrong resumed mode, link operand or continuation");
    }
}`);
        run(bin,["-Xmx160m","-XX:ActiveProcessorCount=1","-m","jdk.compiler/com.sun.tools.javac.Main",
            "-source","8","-target","8","-d",classes,...src(out),...src(path.join(root,"java/src/com/gba2apk/game")),probe]);
        run(bin,["-Xmx64m","-cp",classes,"com.gba2apk.game.Probe"]);jvm++;
    }
    console.log("ARM MOVS linked interworking: "+cli+" CLI audits byte-identical Java; "+jvm+" detached resumes");
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
