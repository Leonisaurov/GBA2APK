"use strict";
// Diagnostic: stock BG enable is not a direct per-row DISPCNT bit.
// In the pinned renderer enabling waits 3 text rows or 2 bitmap rows for
// these steady writes. Require both stock/Java to match the oracle;
// set GBA_BG_ENABLE_EXPECT_FIXED=0 only to diagnose a known old runtime.

const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
    path=require("node:path"),{execFileSync}=require("node:child_process");
const root=path.resolve(__dirname,"../.."),tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-bg-enable-phase-")),
    oracle=process.argv[2]&&path.resolve(process.argv[2]),java=process.env.JAVA_HOME?
        path.join(process.env.JAVA_HOME,"bin/java"):"java";
if(!oracle||process.argv.length!==3)throw new Error("usage: node detached-bg-enable-cpu-phase.js oracle");
const run=(bin,args)=>execFileSync(bin,args,{cwd:root,timeout:80000,encoding:"utf8",maxBuffer:16*1024*1024}).trim();
const src=d=>fs.readdirSync(d).filter(n=>n.endsWith(".java")).map(n=>path.join(d,n));
const probe=`
package com.gba2apk.game;
import java.nio.file.*;
public final class BgEnableProbe {
    private static final int IO=0x04000000, VRAM=0x06000000;
    public static void main(String[] args) throws Exception {
        if(!Program.NO_CARTRIDGE)throw new AssertionError("not detached");
        int addr=IO,p=Integer.parseUnsignedInt(args[0],16);
        for(String row:Files.readAllLines(Paths.get(args[1]))){
            String[] a=row.split(" ");
            int thumb=Integer.parseInt(a[0]),phase=Integer.parseInt(a[1]),cut=Integer.parseInt(a[2]);
            int kind=Integer.parseInt(a[3]),old=Integer.parseInt(a[4]),next=Integer.parseInt(a[5]);
            int gap=Integer.parseInt(a[6]),writes=gap==0?1:2;
            Game g=new Game(new byte[0]);
            if(g.rom.length!=0)throw new AssertionError("cartridge payload");
            g.wh(addr,old);g.wh(0x05000000,0x6208);
            g.wh(0x05000002,0x2010);g.wh(0x05000004,0x4108);
            if(kind==0){
                g.wh(IO+8,0x0800);
                for(int i=0;i<16;i++)g.wh(VRAM+2*i,0x2121);
            }else{
                g.wh(IO+0x20,0x0100);g.wh(IO+0x26,0x0100);
                for(int y=0;y<160;y++)for(int x=0;x<240;x++)
                    g.wh(VRAM+2*(y*240+x),(1+(x+3*y)%13)*0x421);
            }
            g.stepFrame(20000);
            final int[] written={0};
            g.blockObserver=key->{
                int current=written[0];
                if(current>=writes||g.rh(IO+6)!=cut+current*gap||((g.rh(IO+4)>>>1)&1)!=phase)return;
                written[0]++;
                int saved=g.R[15],state=g.CPSR,site=p+8*thumb;
                g.CPSR=0xa00000df|(thumb==1?32:0);g.R[15]=site;
                g.R[0]=addr;g.R[1]=current==0?next:old;
                if(Program.run(g,site|thumb)<=0)throw new AssertionError("missing emitted store");
                g.R[15]=saved;g.CPSR=state;
            };
            g.stepFrame(20000);
            if(written[0]!=writes)throw new AssertionError("missed writes "+row);
            if(cut>=160)g.stepFrame(20000); // observe the frame following a VBlank write
            StringBuilder out=new StringBuilder();
            for(int v:g.pixels()){
                int rgb=(v>>>19&31)|((v>>>11&31)<<5)|((v>>>3&31)<<10);
                for(int shift=0;shift<=10;shift+=5)out.append("0123456789abcdefghijklmnopqrstuv".charAt((rgb>>>shift)&31));
            }
            System.out.println(out);
        }
    }
}
`;
const rgb=p=>[p&31,(p>>>5)&31,p>>>10].map(n=>n.toString(32)).join("");
const text=(rgb(0x2010)+rgb(0x4108)).repeat(120), backdrop=rgb(0x6208).repeat(240);
const bitmap=Array.from({length:160},(_,v)=>
    Array.from({length:240},(_,u)=>rgb((1+(u+3*v)%13)*0x421)).join(""));
const image=(kind,y)=>kind===0?text:bitmap[y];
function fixtures(){
    const rows=[],expected=[],immediate=[],final=[];
    for(let thumb=0;thumb<2;thumb++)for(let blank=0;blank<2;blank++)
    for(let kind=0;kind<2;kind++)for(const initially of [false,true])for(const cut of [21,53,141,200]){
        const base=kind===0?0:3,enable=kind===0?0x100:0x400;
        const old=base|(initially?enable:0),next=old^enable,first=cut+blank;
        // Stock mGBA's mode-specific enable delay is distinct from
        // disabling: at these steady mid-frame writes disable is immediate,
        // while enabling waits three text rows or two bitmap rows.
        // A VBlank change seeds the next frame without a startup delay.
        const on=cut>=160?0:first+(initially?0:kind===0?3:2);
        // A disabled affine layer has not advanced its source cursor. The
        // first enabled screen row therefore reads source row zero.
        const split=at=>Array.from({length:160},(_,y)=>
            ((y<at)===initially)?image(kind,initially?y:y-at):backdrop).join("");
        rows.push([thumb,blank,cut,kind,old,next,0].join(" "));
        expected.push(split(on));
        immediate.push(split(cut>=160?0:first));
        final.push(initially?backdrop.repeat(160):
            Array.from({length:160},(_,y)=>image(kind,y)).join(""));
    }
    for(let thumb=0;thumb<2;thumb++)for(let blank=0;blank<2;blank++)
    for(let kind=0;kind<2;kind++)for(const initially of [false,true])for(const gap of [1,2,4]){
        const base=kind===0?0:3,enable=kind===0?0x100:0x400,delay=kind===0?3:2;
        const old=base|(initially?enable:0),next=old^enable;
        const cut=53,first=cut+blank,second=first+gap;
        rows.push([thumb,blank,cut,kind,old,next,gap].join(" "));
        // Reactivation after one absent row uses the draining pipeline;
        // after the second absent row it must pay startup cost again.
        // Conversely, a disable cancels pending activation immediately.
        const matrix=visible=>{
            let sourceY=0;
            return Array.from({length:160},(_,y)=>visible(y)?image(kind,sourceY++):backdrop).join("");
        };
        expected.push(matrix(y=>initially?
            y<first||y>=second+(gap===1?0:delay):
            y>=first+delay&&y<second));
        immediate.push(matrix(y=>((y<first||y>=second)===initially)));
        final.push(matrix(()=>initially));
    }
    return {rows,expected,immediate,final};
}
function check(out,rows,expected,label){
    const got=out.split("\n");
    assert.equal(got.length,expected.length,label);
    const mismatches=[];
    for(let i=0;i<got.length;i++){
        assert.equal(got[i].length,expected[i].length,label+" shape");
        for(let at=0;at<got[i].length;at++)if(got[i][at]!==expected[i][at]){
            mismatches.push({args:rows[i],x:Math.floor(at/3)%240,y:Math.floor(at/720),channel:at%3,actual:got[i][at],expected:expected[i][at]});
            break;
        }
    }
    assert.equal(mismatches.length,0,label+" "+JSON.stringify(mismatches));
}
try{
    const file=path.join(tmp,"BgEnableProbe.java");
    fs.writeFileSync(file,probe);
    const {rows,expected,immediate,final}=fixtures();
    const fixed=process.env.GBA_BG_ENABLE_EXPECT_FIXED!=="0";
    let oldMismatch=0,immediateMismatch=0;
    const matrix=path.join(tmp,"rows");
    fs.writeFileSync(matrix,rows.join("\n")+"\n");
    for(const off of [0x180,0x434]){
        const cart=path.join(tmp,"synth.gba"),profile=path.join(tmp,"profile.json"),
            gen=path.join(tmp,"gen"+off),classes=path.join(tmp,"classes"+off),
            rom=Buffer.alloc(0x4000,255),p=0x08000000+off;
        rom.writeUInt32LE(0xea00002e,0);rom[0xb2]=0x96;
        for(let n=0;n<31;n++)rom.writeUInt32LE(0xe1a08008,0xc0+n*4);
        rom.writeUInt32LE(0xeaffffdf,0xc0+31*4);
        rom.writeUInt32LE(0xe1c010b0,off);rom.writeUInt32LE(0xeafffffe,off+4);
        rom.writeUInt16LE(0x8001,off+8);rom.writeUInt16LE(0xe7fe,off+10);
        fs.writeFileSync(cart,rom);
        fs.writeFileSync(profile,JSON.stringify({seeds:[p,p+9],relocations:[],observed:[]}));
        check(run(oracle,[cart,p.toString(16),matrix]),rows,expected,"stock mGBA "+off);
        run(process.execPath,["tools/recompiler.js",cart,"64","--profile",profile,"--java-dir",gen,"--no-cartridge","--audit",path.join(tmp,"audit"+off+".json")]);
        fs.unlinkSync(cart);fs.mkdirSync(classes);
        run(java,["-Xmx300m","-XX:ActiveProcessorCount=2","-m","jdk.compiler/com.sun.tools.javac.Main","-source","8","-target","8",
            "-d",classes,...src(gen),...src(path.join(root,"java/src/com/gba2apk/game")),file]);
        const actual=run(java,["-Xmx96m","-cp",classes,"com.gba2apk.game.BgEnableProbe",p.toString(16),matrix]);
        check(actual,rows,fixed?expected:final,"detached JVM "+(fixed?"oracle":"known final-bit limitation")+" "+off);
        actual.split("\n").forEach((row,i)=>{if(row!==expected[i])oldMismatch++;});
        immediate.forEach((row,i)=>{if(row!==expected[i])immediateMismatch++;});
    }
    assert.equal(immediateMismatch,128,"known differences from the immediate per-line model");
    assert.equal(oldMismatch,fixed?0:160);
    if(fixed)console.log("APKC_GBA_BG_ENABLE_CPU_SCANLINE_PHASE_OK 224 cases (96 visible, 32 VBlank, 96 pulse/rebound)");
    else console.log("APKC_GBA_BG_ENABLE_KNOWN_GAP stock/model 224 exact; Java final-bit mismatch 160; immediate model mismatch 128");
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
