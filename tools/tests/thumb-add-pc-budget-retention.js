"use strict";
// A computed target on an untaken path must not spend the budget needed
// by the already translated encoded path. All code and input are synthetic.
const assert=require("node:assert/strict"), fs=require("node:fs"), os=require("node:os"),
    path=require("node:path"), {execFileSync}=require("node:child_process");
const base=process.env.GBA_ADD_PC_TEST_ROOT||path.resolve(__dirname,"../..");
const candidate=process.env.GBA_ADD_PC_CANDIDATE_ROOT||base;
const demonstrate=process.argv.includes("--reproduce-eviction");
const enabled=["--prove-thumb-add-pc-slice"];
const romBase=0x08000000;
const java=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin","java"):"java";
const sources=dir=>fs.readdirSync(dir).filter(name=>name.endsWith(".java")).sort();
function input(start,overlap=false) {
    const rom=Buffer.alloc(0x500,0xff),h=(at,v)=>rom.writeUInt16LE(v,at),
        w=(at,v)=>rom.writeUInt32LE(v>>>0,at);
    const jump=(at,to,op=0xe000,width=11)=>h(at,op|(((to-at-4)>>1)&((1<<width)-1)));
    const calc=start+0x60, encoded=start+0x80;
    w(0,0xea00002e); rom[0xb2]=0x96;
    w(0xc0,0xe59f6000); w(0xc4,0xe12fff16); w(0xc8,romBase+start+1);
    h(start,0x2001);                     // MOVS r0,#1, so BEQ never taken
    jump(start+2,start+0x20,0xd000,8);   // computed edge is discovered first
    h(start+4,0x2555);
    jump(start+6,overlap?calc-2:encoded);
    if(overlap)h(calc-2,0x2777); // existing block naturally falls into the proposed key
    h(start+0x20,0x2338); h(start+0x22,0x46c0); h(start+0x24,0x449f);
    for(const [at,op] of [[calc,0x2666],[encoded,0x2727]]){
        h(at,op); h(at+2,0xdf03); h(at+4,0xe7fe);
    }
    return {rom,calc,encoded};
}
function run(exe,args,cwd=base){
    try{return execFileSync(exe,args,{cwd,encoding:"utf8",maxBuffer:5*1024*1024,stdio:["ignore","pipe","pipe"]});}
    catch(error){throw Error((error.stdout||"")+(error.stderr||"")||error.message);}
}
function build(root,dir,cart,flags=[],cap=5){
    run(process.execPath,["tools/recompiler.js",cart,String(cap),"--profile","tools/profile-empty.json",
        "--java-dir",dir,"--no-cartridge",...flags],root);
    return sources(dir).map(file=>[file,fs.readFileSync(path.join(dir,file),"utf8")]);
}
const dispatch=(files,key)=>files.some(([file,body])=>/^JavaBlock/.test(file)&&
    body.includes("case 0x"+key.toString(16)+":"));
function method(files,key){
    for(const [file,body] of files){
        if(!/^JavaBlock/.test(file))continue;
        const slot=new RegExp("case 0x"+key.toString(16)+": (f[0-9]+)\\(g\\); return ([0-9]+);").exec(body);
        if(!slot)continue;
        const start=body.indexOf("static void "+slot[1]+"(Game g)");
        if(start<0)throw Error("missing Java method");
        const end=body.indexOf("\nstatic void ",start);
        return {cost:Number(slot[2]), body:body.slice(start,end<0?undefined:end).split("\n").slice(1)
            .filter(line=>line!=="}").join("\n").trim()};
    }
    return null;
}
function jvm(temp,emit,encoded,shouldRefuse){
    const classes=fs.mkdtempSync(path.join(temp,"classes-")),src=path.join(classes,"BudgetProbe.java");
    fs.writeFileSync(src,`
package com.gba2apk.game;
final class BudgetProbe {
  static void eq(int x,int y,String label){if(x!=y)throw new AssertionError(label+": "+Integer.toHexString(x));}
  public static void main(String[] a) {
    if(!Program.NO_CARTRIDGE)throw new AssertionError("detached policy");
    Game g=new Game(new byte[0]);
    boolean refused=false;
    try{g.stepLogicFrame(128);}
    catch(IllegalStateException e){
      if(!${shouldRefuse}||!e.getMessage().startsWith("bloque sin traducir PC=${encoded.toString(16)} modo=Thumb"))throw e;
      eq(g.R[15],${encoded},"missing encoded PC");
      refused=true;
    }
    if(refused!=${shouldRefuse})throw new AssertionError("unexpected stop");
    eq(g.R[7],refused?0:0x27,"encoded path marker");
    eq(g.CPSR,0x3f,"Thumb CPSR");
    if(!refused)eq(g.R[15],${encoded+4},"encoded STOP continuation");
  }
}`);
    const game=path.join(base,"java/src/com/gba2apk/game");
    run(java,["-Xmx240m","-XX:ActiveProcessorCount=1","-m","jdk.compiler/com.sun.tools.javac.Main",
        "-source","8","-target","8","-d",classes,...sources(emit).map(f=>path.join(emit,f)),
        ...sources(game).map(f=>path.join(game,f)),src]);
    run(java,["-Xmx96m","-cp",classes,"com.gba2apk.game.BudgetProbe"]);
}
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-add-pc-budget-"));
try{
    for(const offset of [0x200,0x242]){
        const dir=path.join(tmp,offset.toString(16)); fs.mkdirSync(dir);
        const stock=path.join(dir,"stock"),off=path.join(dir,"off"),on=path.join(dir,"on"),
            cart=path.join(dir,"fixture.gba"),{rom,calc,encoded}=input(offset);
        fs.writeFileSync(cart,rom);
        const before=build(base,stock,cart), unchanged=build(candidate,off,cart),
            after=build(candidate,on,cart,enabled);
        fs.unlinkSync(cart);
        assert.deepEqual(unchanged,before,"candidate without flag must match stock byte-for-byte");
        assert(dispatch(before,romBase+encoded+1),"stock includes encoded branch");
        assert(!dispatch(before,romBase+calc+1),"stock does not include computed target");
        if(demonstrate){
            assert(dispatch(after,romBase+calc+1),"prototype spent fixed cap on the computed target");
            assert(!dispatch(after,romBase+encoded+1),"prototype evicted encoded branch");
        }else{
            assert.deepEqual(after,before,"saturated cap: preserve every stock file and dispatch key");
        }
        jvm(dir,stock,romBase+encoded,false);
        jvm(dir,on,romBase+encoded,demonstrate);
        // Candidate collides with the interior of an independently encoded
        // block. Even with ample budget, that block's body/cost may not change.
        const wide=path.join(dir,"wide"),over=path.join(dir,"overlap.gba"),fixture=input(offset,true),
            interior=romBase+fixture.calc+1, predecessor=interior-2;
        fs.mkdirSync(wide);fs.writeFileSync(over,fixture.rom);
        const baselineWide=build(base,path.join(wide,"stock"),over,[],64),
            candidateWide=build(candidate,path.join(wide,"on"),over,enabled,64);
        fs.unlinkSync(over);
        const prior=method(baselineWide,predecessor), subsequent=method(candidateWide,predecessor);
        assert.equal(prior?.cost,2,"stock combined predecessor body");
        if(demonstrate){
            assert(dispatch(candidateWide,interior),"prototype split point");
            assert.equal(subsequent?.cost,1,"prototype rewrote prior dispatch cost");
            assert.notEqual(prior.body,subsequent.body);
        }else assert.deepEqual(subsequent,prior,"prior body and cost unchanged, even at high cap");
    }
    console.log(demonstrate?"Reproduced ADD-PC eviction: two stock detached successes and two prototype missing encoded targets; two high-cap body/cost changes":
        "ADD-PC budget retention: two stock and two candidate detached successes, Java unchanged at natural cap 5 and prior body/cost preserved at cap 64");
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
