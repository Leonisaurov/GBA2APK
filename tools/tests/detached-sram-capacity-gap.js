"use strict";
// Real detached ARM/Thumb guests exercise the size boundary of byte-wide SRAM.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
    path=require("node:path"),{spawnSync}=require("node:child_process");
const root=path.resolve(__dirname,"../.."), java=process.env.JAVA_HOME?
    path.join(process.env.JAVA_HOME,"bin/java"):"java";
const oracle=process.argv[2]&&path.resolve(process.argv[2]);
const sram32=process.argv[3]==="--sram32";
if(!oracle||process.argv.length!==(sram32?4:3))
    throw Error("usage: node detached-sram-capacity-gap.js trusted-mGBA-libretro.so [--sram32]");
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-sram-size-"));
const base=0x08000000,sink=0x02000940,mark=0x345ecb91;
// The same SDK marker identifies SRAM code but cannot attest chip capacity.
// mGBA's normal autodetect chooses 32 KiB; Java chooses independent 64 KiB.
const cases=[],observations=6;
for(const offset of [0x17f,0x27fa,0x6cad,0x7ffe])
    for(const [region,upper,tag] of [[0xe,false,0x31],[0xf,false,0x62],[0xe,true,0x93],[0xf,true,0xc4]])
        cases.push({offset,region,upper,tag});
function run(cmd,args){
    const p=spawnSync(cmd,args,{cwd:root,encoding:"utf8",timeout:65000});
    if(p.error)throw p.error;
    assert.equal(p.status,0,p.stdout+p.stderr);return p.stdout.trim();
}
function fixture(thumb,layout){
    const rom=Buffer.alloc(0x8000), boot=layout?0x1c0:0xc0,
        entry=layout?(thumb?0x512:0x510):0x400, step=0x100;
    const regs=layout?[6,3,4]:[0,1,2], [io,val,out]=regs;
    const w=(at,v)=>rom.writeUInt32LE(v>>>0,at);
    let pc=entry,pool=entry+0xa0;
    function op(v){if(thumb)rom.writeUInt16LE(v,pc);else w(pc,v);pc+=thumb?2:4;}
    function lit(r,v){
        const d=pool-(thumb?((pc+4)&~3):pc+8);
        assert.ok(d>=0 && d<=1020);
        op(thumb?0x4800|(r<<8)|(d>>>2):0xe59f0000|(r<<12)|d);
        w(pool,v);pool+=4;
    }
    function mem(load,size,rd,rn,off){
        if(thumb){
            assert.ok(off>=0 && (off>>size)<32);
            op((load?[0x7800,0x8800,0x6800]:[0x7000,0x8000,0x6000])[size]|
                ((off>>size)<<6)|(rn<<3)|rd);
        }else{
            const u=off>=0?0x800000:0, n=Math.abs(off);
            const code=size===1?(load?0xe15000b0:0xe14000b0)|((n&0xf0)<<4)|(n&15):
                (load?0xe5100000:0xe5000000)|(size===0?0x400000:0)|n;
            op(code|u|(rn<<16)|(rd<<12));
        }
    }
    const branch=dest=>op(thumb?0xe000|(((dest-pc-4)>>1)&0x7ff):
        0xea000000|(((dest-pc-8)>>2)&0xffffff));
    w(0,0xea000000|((boot-8)>>2));rom[0xb2]=0x96;
    w(boot,0xe321f0df); // Disable asynchronous CPU IRQ.
    if(thumb){w(boot+4,0xe59f0000);w(boot+8,0xe12fff10);w(boot+12,base+entry+1);}
    else w(boot+4,0xea000000|((entry-boot-12)>>2));
    rom.write("SRAM_V113",0x7000,"ascii");
    const stock=[],detached=[], stockBytes=new Map(),detachedBytes=new Map();
    for(const [i,{offset,region,upper,tag}] of cases.entries()){
        const begin=entry+i*step;
        pc=begin;pool=(begin+0xa0+3)&~3;
        lit(out,sink+i*observations*4);
        const address=(region<<24)+offset+(upper?0x8000:0);
        lit(io,address);lit(val,tag^layout);mem(false,0,val,io,0);
        stockBytes.set(address&0x7fff,tag^layout);
        detachedBytes.set(address&0xffff,tag^layout);
        const reads=[[0,0x0e000000+offset],[0,0x0e008000+offset],
            [0,0x0f000000+offset],[0,0x0f008000+offset],[0,0x0e000000+offset+1],
            [0,0x0f008000+offset+1]];
        for(const [j,[size,location]] of reads.entries()){
            lit(io,location);mem(true,size,val,io,0);mem(false,2,val,out,j*4);
        }
        stock.push(reads.map(([,p])=>stockBytes.get(p&0x7fff)??255));
        detached.push(reads.map(([,p])=>detachedBytes.get(p&0xffff)??255));
        branch(begin+step);
        assert.ok(pc<begin+0xa0&&pool<=begin+step);
    }
    pc=entry+cases.length*step;pool=(pc+0x30+3)&~3;
    lit(out,sink+cases.length*observations*4);lit(val,mark);mem(false,2,val,out,0);
    op(thumb?0x2000|(val<<8):0xe3a00000|(val<<12));
    op(thumb?0xdf03:0xef030000);branch(pc);
    return {rom,stock,detached};
}
const probe=`package com.gba2apk.game;
final class SramCapacityGap {
    public static void main(String[] args) {
        if(!Program.NO_CARTRIDGE||Program.SAVE_KIND!=${sram32?4:0})throw new AssertionError("cartridge still present");
        Game g=new Game(new byte[0]);
        g.stepLogicFrame(50000);
        for(int i=0;i<${cases.length*observations+1};i++)System.out.printf("%08x ",g.rw(0x02000940+i*4));
        verifySaveFormat();
    }
    static void verifySaveFormat(){
        Game g=new Game(new byte[0]);
        byte[] saved=g.save();
        int n=${sram32?32768:65536};
        if(saved.length!=n||g.hasSram32()!=${sram32})throw new AssertionError("wrong save capacity");
        java.util.Arrays.fill(saved,(byte)0x32);
        g.loadSave(saved);
        if(!java.util.Arrays.equals(saved,g.save()))throw new AssertionError("save round trip");
        byte[] external=new byte[32768];
        for(int i=0;i<external.length;i++)external[i]=(byte)(i^(i>>>7));
        Game imported=new Game(new byte[0]);
        if(!imported.hasSram32()){
            try{imported.loadSave(external);throw new AssertionError("legacy recovery accepted short save");}
            catch(IllegalArgumentException expected){ /* Strict old entry point unchanged. */ }
        }
        for(int size:new int[]{8192,32767,32769,65536}){
            byte[] before=imported.save();
            try{imported.importSram32(new byte[size]);throw new AssertionError("accepted wrong medium size");}
            catch(IllegalArgumentException expected){
                if(!java.util.Arrays.equals(before,imported.save()))throw new AssertionError("reject touched save");
            }
        }
        imported.importSram32(external);
        Game late=new Game(new byte[0]);
        late.stepLogicFrame(50000);
        byte[] lateBefore=late.save();
        try{late.importSram32(external);throw new AssertionError("import accepted after guest execution");}
        catch(IllegalStateException expected){
            if(!java.util.Arrays.equals(lateBefore,late.save()))throw new AssertionError("late import touched save");
        }
        byte[] got=imported.save();
        if(got.length!=n||!java.util.Arrays.equals(java.util.Arrays.copyOf(got,32768),external))
            throw new AssertionError("stock bytes not preserved");
        for(int i=32768;i<got.length;i++)if(got[i]!=(byte)255)throw new AssertionError("upper half not erased");
        try{imported.importSram32(new byte[32768]);throw new AssertionError("overwrote populated save");}
        catch(IllegalStateException expected){
            if(!java.util.Arrays.equals(got,imported.save()))throw new AssertionError("second import touched save");
        }
        if(!g.hasSram32())return;
        byte[] legacy=new byte[65536];
        java.util.Arrays.fill(legacy,(byte)255);
        java.util.Arrays.fill(legacy,0,32768,(byte)0xac);
        byte[] want=java.util.Arrays.copyOf(legacy,32768);
        g.loadSave(legacy);
        if(!java.util.Arrays.equals(g.save(),want))throw new AssertionError("lossless erased conversion");
        System.arraycopy(legacy,0,legacy,32768,32768);
        g.loadSave(legacy);
        if(!java.util.Arrays.equals(g.save(),want))throw new AssertionError("lossless mirror conversion");
        legacy[32768]=(byte)0x37;
        try{
            g.loadSave(legacy);
            throw new AssertionError("lossy conversion accepted");
        }catch(IllegalArgumentException expected){
            if(!java.util.Arrays.equals(g.save(),want))throw new AssertionError("lossy import modified state");
        }
    }
}`;
const python=String.raw`
from pathlib import Path
import runpy,struct,sys
capture=runpy.run_path(sys.argv[1])["snapshot"]
state=capture(Path(sys.argv[2]),Path(sys.argv[3]).read_bytes())
count=int(sys.argv[4])
marker=struct.pack("<I",0x345ecb91)
pos=state.find(marker)
assert pos>=count*4 and state.find(marker,pos+1)==-1
print(" ".join("%08x"%n for n in struct.unpack_from(f"<{count+1}I",state,pos-count*4)))
`;
const sources=d=>fs.readdirSync(d).filter(n=>n.endsWith(".java")).map(n=>path.join(d,n));
function decode(s){
    assert.match(s,/^(?:[0-9a-f]{8} )*[0-9a-f]{8}$/);
    const words=s.split(" ").map(v=>parseInt(v,16));
    assert.equal(words.pop(),mark,"guest completion");
    assert.equal(words.length,cases.length*observations);
    return cases.map((_,i)=>words.slice(i*observations,(i+1)*observations));
}
try {
    let contrasts=0;
    const p=path.join(tmp,"SramCapacityGap.java");
    fs.writeFileSync(p,probe);
    for(const layout of [0,1])for(const thumb of [false,true]){
        const d=fs.mkdtempSync(path.join(tmp,"guest-")),cart=path.join(d,"guest.gba"),
            gen=path.join(d,"generated"), classes=path.join(d,"classes"),f=fixture(thumb,layout);
        const label=`${thumb?"Thumb":"ARM"} layout=${layout}`;
        fs.mkdirSync(classes);fs.writeFileSync(cart,f.rom);
        {
            const reference=run("python3",["-c",python,"tools/tests/dma-writeonly-openbus-oracle.py",
                oracle,cart,String(cases.length*observations)]);
            assert.deepEqual(decode(reference),f.stock,"mGBA "+label);
            console.log("mGBA matches: "+label);
        }
        run(process.execPath,["tools/recompiler.js",cart,"320","--profile","tools/profile-empty.json",
            "--java-dir",gen,"--no-cartridge","--audit",path.join(d,"report.json"),...(sram32?["--sram32"]:[])]);
        const media=JSON.parse(fs.readFileSync(path.join(d,"report.json"),"utf8")).saveMedia;
        assert.equal(media.detachedSaveKind,sram32?4:0);
        assert.equal(media.explicitSramBytes,sram32?32768:undefined);
        fs.unlinkSync(cart);
        run(java,["-XX:-UsePerfData","-Xmx320m","-XX:ActiveProcessorCount=1",
            "-m","jdk.compiler/com.sun.tools.javac.Main","-source","8","-target","8","-d",classes,
            ...sources(gen),...sources(path.join(root,"java/src/com/gba2apk/game")),p]);
        const sdk=process.env.GBA2APK_TEST_ANDROID_JAR;
        if(sdk&&sram32&&label==="ARM layout=0"){
            run(java,["-XX:-UsePerfData","-Xmx320m","-XX:ActiveProcessorCount=1",
                "-m","jdk.compiler/com.sun.tools.javac.Main","-source","8","-target","8",
                "-cp",[classes,path.resolve(sdk)].join(path.delimiter),"-d",classes,
                ...sources(path.join(root,"java/android/com/gba2apk/game"))]);
            console.log("Android front end compiles with the SRAM32 detached program.");
        }
        const actual=decode(run(java,["-XX:-UsePerfData","-Xmx120m","-cp",classes,
            "com.gba2apk.game.SramCapacityGap"]));
        for(const [i,expected] of (sram32?f.stock:f.detached).entries()){
            assert.deepEqual(actual[i],expected,`${label} write #${i}: ${JSON.stringify(cases[i])}`);
            for(const [j,value] of actual[i].entries())if(f.stock[i][j]!==value)contrasts++;
        }
    }
    assert.equal(contrasts,sram32?0:128);
    if(sram32){
        const f=fixture(false,0).rom;
        const reject=(payload,flags,diagnostic)=>{
            const cart=path.join(tmp,"reject.gba"), output=path.join(tmp,"rejected");
            fs.writeFileSync(cart,payload);
            const result=spawnSync(process.execPath,["tools/recompiler.js",cart,"320","--profile",
                "tools/profile-empty.json","--java-dir",output,"--sram32",...flags],{cwd:root,encoding:"utf8"});
            assert.notEqual(result.status,0);
            assert.ok(result.stderr.includes(diagnostic),result.stderr);
            assert.equal(fs.existsSync(output),false);
        };
        reject(f,[],"requiere Java sin cartucho");
        f.write("EEPROM_V",0x7040,"ascii");
        reject(f,["--no-cartridge"],"sin marcadores Flash o EEPROM");
        f.fill(0,0x7000,0x7050);
        reject(f,["--no-cartridge"],"requiere marcador SRAM_V");
    }
    console.log(`PASS ${cases.length*4} SRAM sequences, ${cases.length*observations*4} observations; ${contrasts} exact differences at the 32-KiB alias only.`);
} finally { fs.rmSync(tmp,{recursive:true,force:true}); }
