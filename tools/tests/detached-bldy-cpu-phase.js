"use strict";
// Independent RGB555 BLDY model. A live CPU store before the drawing
// cutoff affects this row; a store in HBlank first affects its successor.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
    path=require("node:path"),{execFileSync}=require("node:child_process");
const root=path.resolve(__dirname,"../.."),tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-bldy-phase-")),
    oracle=process.argv[2]&&path.resolve(process.argv[2]),java=process.env.JAVA_HOME?
        path.join(process.env.JAVA_HOME,"bin/java"):"java";
if(!oracle||process.argv.length!==3)throw new Error("usage: node detached-bldy-cpu-phase.js oracle");
const run=(bin,args)=>execFileSync(bin,args,{cwd:root,timeout:80000,encoding:"utf8",maxBuffer:4*1024*1024}).trim();
const src=d=>fs.readdirSync(d).filter(n=>n.endsWith(".java")).map(n=>path.join(d,n));
const probe=`
package com.gba2apk.game;
import java.nio.file.*;
public final class BldyCpuPhaseProbe {
    private static final int IO=0x04000000, VRAM=0x06000000;
    public static void main(String[] args) throws Exception {
        if(!Program.NO_CARTRIDGE)throw new AssertionError("not detached");
        int addr=IO+0x54,p=Integer.parseUnsignedInt(args[0],16);
        for(String row:Files.readAllLines(Paths.get(args[1]))){
            String[] a=row.split(" ");
            int thumb=Integer.parseInt(a[0]),phase=Integer.parseInt(a[1]),cut=Integer.parseInt(a[2]);
            int style=Integer.parseInt(a[3]),old=Integer.parseInt(a[4]),next=Integer.parseInt(a[5]);
            Game g=new Game(new byte[0]);
            if(g.rom.length!=0)throw new AssertionError("cartridge payload");
            g.wh(IO,0x403);g.wh(IO+0x20,256);g.wh(IO+0x26,256);
            for(int i=0;i<240*160;i++)g.wh(VRAM+2*i,(i&1)==0?0x103f:0x7fa4);
            g.wh(IO+0x50,(style<<6)|4); // brighten/darken only BG2
            g.wh(addr,old);
            final boolean[] written={false};
            g.blockObserver=key->{
                if(written[0]||g.rh(IO+6)!=cut||((g.rh(IO+4)>>>1)&1)!=phase)return;
                written[0]=true;
                int saved=g.R[15],state=g.CPSR,site=p+8*thumb;
                g.CPSR=0xa00000df|(thumb==1?32:0);g.R[15]=site;
                g.R[0]=addr;g.R[1]=next;
                if(Program.run(g,site|thumb)<=0)throw new AssertionError("missing emitted store");
                g.R[15]=saved;g.CPSR=state;
            };
            g.stepFrame(20000);
            if(!written[0])throw new AssertionError("not written "+row);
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
// The oracle compares all three exact five-bit components rather than
// just whether a pixel changed. 17 and 31 saturate at 16, which also
// distinguishes rounding errors on unsaturated odd-channel values.
function bright(code,factor,lighten,native32){
    const values=[code&31,(code>>>5)&31,code>>>10];
    const t=Math.min(16,factor)/16;
    return values.map((v,component)=>{
        if(!native32)return (lighten?v+Math.floor((31-v)*t):v-Math.floor(v*t)).toString(32);
        // Stock 32-bit mGBA expands each channel first, operates on
        // the packed RGB lane at its native integer scale, then the
        // probe truncates to five bits. This is not the Java RGB555
        // model and notably has different rounding near extremes.
        const expanded=(v<<3)|(v>>>2),lane=256**component;
        const shifted=expanded*lane;
        const result=lighten?shifted+Math.floor((255*lane-shifted)*t):shifted-Math.floor(shifted*t);
        return Math.floor(result/(8*lane)).toString(32);
    }).join("");
}
function fixtures(){
    const rows=[],expected=[],nativeExpected=[];
    for(let thumb=0;thumb<2;thumb++)for(let blank=0;blank<2;blank++)
    for(const style of [2,3])for(const [cut,old,next] of [[37,0,9],[97,9,17],[141,31,3]]){
        rows.push([thumb,blank,cut,style,old,next].join(" "));
        for(const [native32,frame] of [[false,expected],[true,nativeExpected]]){
            frame.push(Array.from({length:160},(_,y)=>{
                const factor=y<cut+blank?old:next;
                return (bright(0x103f,factor,style===2,native32)+bright(0x7fa4,factor,style===2,native32)).repeat(120);
            }).join(""));
        }
    }
    return {rows,expected,nativeExpected};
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
    const file=path.join(tmp,"BldyCpuPhaseProbe.java");
    fs.writeFileSync(file,probe);
    const {rows,expected,nativeExpected}=fixtures();
    let differingPixels=0;
    for(let i=0;i<rows.length;i++)for(let at=0;at<expected[i].length;at+=3)
        if(expected[i].slice(at,at+3)!==nativeExpected[i].slice(at,at+3))differingPixels++;
    assert(differingPixels>0,"fixture must expose cross-format quantization");
    console.log("Expected cross-format RGB5 rounding differences:",differingPixels*2,"pixels across 48 cases");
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
        check(run(oracle,[cart,p.toString(16),matrix]),rows,nativeExpected,"stock mGBA 32-bit "+off);
        run(process.execPath,["tools/recompiler.js",cart,"64","--profile",profile,"--java-dir",gen,"--no-cartridge","--audit",path.join(tmp,"audit"+off+".json")]);
        fs.unlinkSync(cart);fs.mkdirSync(classes);
        run(java,["-Xmx300m","-XX:ActiveProcessorCount=2","-m","jdk.compiler/com.sun.tools.javac.Main","-source","8","-target","8",
            "-d",classes,...src(gen),...src(path.join(root,"java/src/com/gba2apk/game")),file]);
        check(run(java,["-Xmx96m","-cp",classes,"com.gba2apk.game.BldyCpuPhaseProbe",p.toString(16),matrix]),rows,expected,"detached JVM "+off);
    }
    console.log("APKC_GBA_BLDY_CPU_SCANLINE_PHASE_OK 48 cases 1843200 pixels per renderer-specific model");
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
