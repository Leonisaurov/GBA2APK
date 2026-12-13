"use strict";

// Original synthetic ARM/Thumb WaveData in canonical WRAM, then a ROM-free JVM.
// Optional trusted mGBA core supplies HLE witnesses; this is not physical BIOS parity.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
    path=require("node:path"),{spawnSync}=require("node:child_process");
const root=path.resolve(__dirname,"../.."), temp=fs.mkdtempSync(path.join(os.tmpdir(),"midi-bios-")),
    java=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin/java"):"java",
    oracle=process.argv[2]&&path.resolve(process.argv[2]), baseline=process.env.MIDI_KNOWN_MISSING==="1";
const marker=0x7c592ab1, guard=0x3b12d69f;
const vectors=[[1000000,72,0],[0x800000,60,128],[0x0080000d,127,255],[0x11223344,0,0],
    [0,0,255],[0xffffffff,120,37],[0x1f,120,0],[0x1000,120,0],[0x01000001,120,3],[2340464,118,248]];
const denied=[[0x02001731,60,0],[0x0203fffc,60,0],[0x03007dfc,60,0],
    [0x08000600,60,0],[0x02040000,60,0],[0x06000000,60,0],[0x04000000,60,0],
    [0x02001730,-1,0],[0x02001730,128,0],[0x02001730,60,-1],[0x02001730,60,256]];
const hex=n=>(n>>>0).toString(16).padStart(8,"0");
function run(cmd,args){
    const r=spawnSync(cmd,args,{cwd:root,encoding:"utf8",timeout:45000});
    if(r.error)throw r.error;
    assert.equal(r.status,0,r.stdout+r.stderr);
    return r.stdout.trim();
}
function fixture(thumb,swap,[wave,key,fine,word]){
    const rom=Buffer.alloc(0x40100),boot=swap?0x240:0xc0,entry=swap?0x4c2:0x3a2,post=0x600;
    const w=(p,x)=>rom.writeUInt32LE(x>>>0,p);let pc=boot,lp=0x1000;
    const ins=x=>{w(pc,x);pc+=4;}, ldr=(r,x)=>{ins(0xe59f0000|(r<<12)|(lp-pc-8));w(lp,x);lp+=4;};
    const store=(r,base,off)=>ins(0xe5800000|(base<<16)|(r<<12)|off);
    w(0,0xea000000|((boot-8)>>2));rom[0xb2]=0x96;ins(0xe321f09f);
    ldr(0,wave);ldr(1,key);ldr(2,fine);ldr(4,0x02000400);ldr(5,guard);
    if(word!==undefined){store(5,0,0);ldr(6,word);store(6,0,4);store(5,0,8);}
    if(thumb){
        ldr(3,0x08000001+entry);ins(0xe12fff13);
        [0xdf1f,0x4b00,0x4718].forEach((x,i)=>rom.writeUInt16LE(x,entry+2*i));
        w(entry+6,0x08000000+post);
    }else{
        ins(0xef1f0000);ins(0xea000000|((post-pc-8)>>2));
    }
    pc=post;
    store(0,4,0);store(1,4,4);store(2,4,8);
    if(word!==undefined){
        ldr(6,wave);
        for(const [from,to] of [[0,12],[4,16],[8,60]]){
            ins(0xe5965000|from);store(5,4,to);
        }
    }
    ldr(5,marker^1);ins(0xe2255001);store(5,4,20);ins(0xe3a05000);ins(0xef030000);ins(0xeafffffe);
    return rom;
}
const probe=`package com.gba2apk.game;
final class MidiProbe {
  static int arg(String s){return Integer.parseUnsignedInt(s,16);}
  public static void main(String[] a){
    if(!Program.NO_CARTRIDGE)throw new AssertionError("not detached");
    Game g=new Game(new byte[0]);
    try {g.stepLogicFrame(128);}
    catch(IllegalStateException e){
      if(g.R[0]!=arg(a[0])||g.R[1]!=arg(a[1])||g.R[2]!=arg(a[2])||g.rw(0x02000414)!=0)
        throw new AssertionError("mutation before refusal",e);
      System.out.print(e.getMessage());return;
    }
    for(int off:new int[]{0,4,8,12,16,20,60,64,68,72})System.out.printf("%08x ",g.rw(0x02000400+off));
  }
}`;
const expected=(word,key,fine)=>Math.trunc(Math.fround(Math.fround(word)/Math.fround(
    Math.pow(2,Math.fround(Math.fround(180-key-fine/256)/12)))));
function sources(dir){return fs.readdirSync(dir).filter(x=>x.endsWith(".java")).map(x=>path.join(dir,x));}
try{
    const test=path.join(temp,"MidiProbe.java");fs.writeFileSync(test,probe);
    const runtime=path.join(root,"java/src/com/gba2apk/game");
    let files=sources(runtime);
    if(!baseline){
        // Ephemeral lab overlay only: the repository Game.swi remains unchanged.
        const original=path.join(runtime,"Game.java"), overlay=path.join(temp,"Game.java");
        const marker="    private static final int[] ARC_COEFFICIENTS";
        const src=fs.readFileSync(original,"utf8")
            .replace(/^            case 0x1f:biosMidi(?:Octave|Key2Freq)\(\);return;\n/m,"");
        const fallback='            default:unsupported("BIOS SWI ';
        assert.equal(src.split(marker).length,2);
        assert.equal(src.split(fallback).length,2);
        const method=fs.readFileSync(path.join(root,"experiments/bios-midi-frequency/GameMethod.java.inc"),"utf8");
        fs.writeFileSync(overlay,src.replace(fallback,"            case 0x1f: biosMidiKey2Freq();return;\n"+fallback)
            .replace(marker,method+marker));
        files=files.map(p=>p===original?overlay:p);
    }
    let accepted=0,rejected=0,mga=0,hostRounding=0,missing=0;
    for(const thumb of [false,true])for(const swap of [false,true]){
        const address=swap?0x03001730:0x02001730;
        const cases=[...vectors.map(([word,key,fine])=>[address,key,fine,word]),...denied]
            .slice(baseline?1:0,baseline?2:undefined);
        for(const c of cases){
            const [wave,key,fine,word]=c, d=fs.mkdtempSync(path.join(temp,"probe-")),
                cart=path.join(d,"wave.gba"),out=path.join(d,"java"),classes=path.join(d,"bin");
            fs.mkdirSync(classes);fs.writeFileSync(cart,fixture(thumb,swap,c));
            const want=word===undefined?null:[expected(word,key,fine),key,fine,guard,word,marker,guard,0,0,0].map(hex).join(" ");
            if(oracle&&want!==null){
                const actual=run("python3",["java/tests/holdout/snapshot_mgba.py",oracle,cart]);
                // System exp2f implementations may differ in their last bit;
                // this authored boundary exposes the known final one-unit contrast.
                if(word===2340464&&actual!==want){
                    assert.equal(actual,hex(expected(word,key,fine)-1)+want.slice(8),"mGBA rounding witness");
                    hostRounding++;
                }else{
                    assert.equal(actual,want,"mGBA HLE "+[thumb,swap,...c].map(String));
                    mga++;
                }
            }
            run(process.execPath,["tools/recompiler.js",cart,"160","--profile","tools/profile-empty.json",
                "--java-dir",out,"--no-cartridge"]);
            fs.unlinkSync(cart);
            run(java,["-XX:-UsePerfData","-XX:ActiveProcessorCount=1","-Xmx320m","-m",
                "jdk.compiler/com.sun.tools.javac.Main","-source","8","-target","8","-d",classes,
                ...sources(out),...files,test]);
            const actual=run(java,["-XX:-UsePerfData","-cp",classes,"com.gba2apk.game.MidiProbe",...[wave,key,fine].map(hex)]);
            if(baseline){assert.ok(actual.includes("BIOS SWI 1f en")||actual.includes("tono fuera de una octava exacta"),actual);missing++;}
            else if(want===null){assert.ok(actual.includes("MidiKey2Freq"),actual);rejected++;}
            else {assert.equal(actual,want,[thumb,swap,...c].map(String).join(" "));accepted++;}
        }
    }
    if(baseline)console.log(`MidiKey2Freq stock: ${missing} detached refusals; ${mga} mGBA HLE returns`);
    else console.log(`MidiKey2Freq: ${accepted} detached cases; ${rejected} refusals; ${mga} matching mGBA HLE cases; ${hostRounding} known host exp2f rounding contrasts`);
}finally{fs.rmSync(temp,{recursive:true,force:true});}
