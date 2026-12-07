"use strict";
const fs=require("node:fs"),path=require("node:path"),os=require("node:os"),assert=require("node:assert/strict");
const {execFileSync}=require("node:child_process");
const {readDetachedDispatch,compareDetachedDispatch}=require("../../tools/check-detached-dispatch-delta");
const root=path.resolve(__dirname,"../.."), temp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-factory-irq-"));
const dep=process.env.GBA2APK_FACTORY_DEPS, sdk=process.env.BUILD_TOOLS_DIR;
const tool=n=>process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin",n):n;
assert(process.argv.length===2&&dep&&sdk,"Set GBA2APK_FACTORY_DEPS, BUILD_TOOLS_DIR and optionally JAVA_HOME");
function execute(cmd,args){
    try{return execFileSync(cmd,args,{cwd:root,encoding:"utf8",timeout:120000});}
    catch(e){process.stderr.write(e.stderr??"");throw e;}
}
try {
    const bundle=path.join(temp,"bundle"), classes=path.join(temp,"classes");
    fs.mkdirSync(bundle);fs.mkdirSync(classes);
    execute("bash",["factory/stage-compiler.sh",bundle]);
    execute(process.execPath,["factory/lower-bundle-syntax.js",bundle,path.join(dep,"babel.js")]);
    const jars=["ecj.jar","rhino.jar","r8.jar"].map(file=>path.join(dep,file)).concat(path.join(sdk,"lib/apksigner.jar"));
    const classpath=jars.join(path.delimiter), javaSources=path.join(root,"factory/src/com/gba2apk/factory");
    execute(tool("javac"),["--release","8","-cp",classpath,"-d",classes,
        ...fs.readdirSync(javaSources).filter(f=>f.endsWith(".java")).map(f=>path.join(javaSources,f)),
        "factory/tests/FactoryRomIrqProbe.java"]);
    const rom=Buffer.alloc(0x900,0xff),w=(p,v)=>rom.writeUInt32LE(v>>>0,p),h=(p,v)=>rom.writeUInt16LE(v,p);
    rom.fill(0,4,0xc0);w(0,0xea00002e);
    w(0xc0,0xe59f7000);w(0xc4,0xe12fff17);w(0xc8,0x08000101);
    h(0x100,0x4b05);h(0x102,0x4e04);h(0x104,0x601e);h(0x106,0xe7fe);
    w(0x114,0x08000201);w(0x118,0x03007ffc);
    [0xe3a00301,0xe59f101c,0xe2800c02,0xe1d020b2,0xe1c020b2,
        0xe1d130b0,0xe1833002,0xe1c130b0,0xe12fff1e].forEach((op,i)=>w(0x200+4*i,op));
    w(0x228,0x03007ff8);
    for(let i=0;i<10;i++){
        const at=0x340+i*0x40;
        h(at,0xe7fe);w(0x300+4*i,0x08000001+at);
    }
    const input=path.join(temp,"fixture.gba"),shimFile=path.join(bundle,"node-shim.js");
    const shim=fs.readFileSync(shimFile,"utf8"),flag='process.argv.push("--reserve-rom-arm-irq")';
    assert.equal(shim.split(flag).length,2,"unexpected compiled shim gate");
    function compile(name,budget,{disabled=false,annotated=false,badStore=false}={}){
        const candidate=Buffer.from(rom);
        if(badStore)candidate.writeUInt16LE(0x801e,0x104);
        fs.writeFileSync(input,candidate);
        fs.writeFileSync(shimFile,disabled?shim.replace(flag,"void 0"):shim);
        fs.writeFileSync(path.join(bundle,"profile.json"),JSON.stringify({
            seeds:[],relocations:[],...(annotated?{observed:[]}:{}),
        }));
        const output=path.join(temp,name);
        execute(tool("java"),["-Xmx384m","-cp",classes+path.delimiter+classpath,
            "com.gba2apk.factory.FactoryRomIrqProbe",bundle,input,output,String(budget)]);
        return readDetachedDispatch(output,false,true);
    }
    function executeIrq(output){
        const gameClasses=path.join(temp,"game-classes"), probe=path.join(temp,"CheckIrq.java");
        fs.mkdirSync(gameClasses);
        fs.writeFileSync(probe,`
package com.gba2apk.game;
public final class CheckIrq {
    public static void main(String[] args){
        Game game=new Game(new byte[0]);
        game.stepFrame(700000);
        if(game.rw(0x03007ffc)!=0x08000201)throw new AssertionError("original vector wasn't published");
        game.wh(0x04000200,1);
        game.wh(0x04000004,8);
        game.wh(0x04000208,1);
        game.stepFrame(700000);
        if((game.rh(0x03007ff8)&1)==0||(game.rh(0x04000202)&1)!=0||(game.CPSR&32)==0)
            throw new AssertionError("BIOS ARM interrupt was not acknowledged and returned to Thumb");
    }
}`);
        const sources=d=>fs.readdirSync(d).filter(f=>f.endsWith(".java")).map(f=>path.join(d,f));
        execute(tool("javac"),["--release","8","-d",gameClasses,probe,...sources(output),
            ...sources(path.join(root,"java/src/com/gba2apk/game"))]);
        execute(tool("java"),["-Xmx96m","-cp",gameClasses,"com.gba2apk.game.CheckIrq"]);
    }
    for(const [index,budget,opts,expected] of [
        [0,96,{},"0x08000200"],[1,10,{},null],[2,96,{annotated:true},null],[3,96,{badStore:true},null]
    ]){
        const before=compile("before"+index,budget,{...opts,disabled:true}),after=compile("after"+index,budget,opts);
        const delta=compareDetachedDispatch(before,after);
        assert.deepEqual(delta.added,expected?[expected]:[]);
        assert.deepEqual(delta.removed,[]);
        assert.deepEqual(delta.changedBlockBodies,[]);
        assert.deepEqual(delta.changedCycleCosts,[]);
    }
    executeIrq(path.join(temp,"after0"));
    console.log("PASS actual Factory Rhino detached IRQ: additive, exhausted budget, annotated profile and nonpublisher, JVM ACK with empty cartridge");
}finally{fs.rmSync(temp,{recursive:true,force:true});}
