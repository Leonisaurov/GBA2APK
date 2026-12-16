"use strict";
// Live BLDY writes with saturation, brighten/darken, and window-masked effects.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
    path=require("node:path"),{execFileSync}=require("node:child_process");
const root=path.resolve(__dirname,"../.."),tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-brightness-y-")),
    oracle=process.argv[2]&&path.resolve(process.argv[2]),java=process.env.JAVA_HOME?
        path.join(process.env.JAVA_HOME,"bin/java"):"java";
if(!oracle||process.argv.length!==3)throw new Error("usage: node detached-brightness-y-phase.js oracle");
const run=(bin,args)=>execFileSync(bin,args,{cwd:root,timeout:80000,encoding:"utf8",maxBuffer:10*1024*1024}).trim();
const src=d=>fs.readdirSync(d).filter(n=>n.endsWith(".java")).map(n=>path.join(d,n));
const probe=`
package com.gba2apk.game;
import java.nio.file.*;
public final class BrightnessYPhaseProbe {
    private static final int IO=0x04000000, VRAM=0x06000000;
    public static void main(String[] args) throws Exception {
        if(!Program.NO_CARTRIDGE)throw new AssertionError("not detached");
        int p=Integer.parseUnsignedInt(args[0],16);
        for(String row:Files.readAllLines(Paths.get(args[1]))){
            String[] a=row.split(" ");
            int thumb=Integer.parseInt(a[0]),phase=Integer.parseInt(a[1]),cut=Integer.parseInt(a[2]),mode=Integer.parseInt(a[5]);
            int old=Integer.parseInt(a[3]),next=Integer.parseInt(a[4]),addr=IO+0x54;
            Game g=new Game(new byte[0]);
            if(g.rom.length!=0)throw new AssertionError("cartridge payload");
            g.wh(addr,old);g.wh(0x05000000,0x6000);
            g.wh(IO,0x2403);g.wh(IO+0x20,256);g.wh(IO+0x26,256);
            g.wh(IO+0x40,0x279d);g.wh(IO+0x44,0x00a0);
            g.wh(IO+0x48,0x24);g.wh(IO+0x4a,4);
            g.wh(IO+0x50,4|(mode<<6));
            for(int y=0;y<160;y++)for(int x=0;x<240;x++)
                g.wh(VRAM+2*(240*y+x),((x^y)&1)!=0?0x0180:0x0018);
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
            for(int pixel:g.pixels()){
                int rgb=(pixel>>>19&31)|((pixel>>>11&31)<<5)|((pixel>>>3&31)<<10);
                for(int shift=0;shift<=10;shift+=5)out.append("0123456789abcdefghijklmnopqrstuv".charAt((rgb>>>shift)&31));
            }
            System.out.println(out);
        }
    }
}
`;
// The window leaves BG2 visible everywhere but disables the effect outside.
// Chosen darken products divide evenly for stock RGB555 packed lanes;
// this isolates scanline latching and does not adjudicate fractional rounding.
function fixtures(finalYOnly=false){
    const rows=[],expected=[];
    for(let thumb=0;thumb<2;thumb++)for(let blank=0;blank<2;blank++)
    for(const cut of [1,151])for(const mode of [2,3])
    for(const [old,next] of [[0,8],[8,31],[16,4],[31,0]]){
        rows.push([thumb,blank,cut,old,next,mode].join(" "));
        let pixels="";
        for(let y=0;y<160;y++) for(let x=0;x<240;x++){
            const bg=(x^y)&1?0x0180:0x0018;
            const effective=Math.min(16,(!finalYOnly&&y<cut+blank)?old:next);
            for(const shift of [0,5,10]){
                const v=(bg>>>shift)&31;
                const scaled=mode===2?v+Math.floor((31-v)*effective/16):v-Math.floor(v*effective/16);
                pixels+=(x>=39&&x<157?scaled:v).toString(32);
            }
        }
        expected.push(pixels);
    }
    return {rows,expected};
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
    const file=path.join(tmp,"BrightnessYPhaseProbe.java");
    fs.writeFileSync(file,probe);
    const {rows,expected}=fixtures();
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
        check(run(oracle,[cart,p.toString(16),matrix]),rows,expected,"mGBA "+off);
        run(process.execPath,["tools/recompiler.js",cart,"64","--profile",profile,"--java-dir",gen,"--no-cartridge","--audit",path.join(tmp,"audit"+off+".json")]);
        fs.unlinkSync(cart);fs.mkdirSync(classes);
        run(java,["-Xmx300m","-XX:ActiveProcessorCount=2","-m","jdk.compiler/com.sun.tools.javac.Main","-source","8","-target","8",
            "-d",classes,...src(gen),...src(path.join(root,"java/src/com/gba2apk/game")),file]);
        check(run(java,["-Xmx96m","-cp",classes,"com.gba2apk.game.BrightnessYPhaseProbe",p.toString(16),matrix]),rows,expected,"detached JVM "+off);
        if(off===0x180){
            const srcPath=path.join(root,"java/src/com/gba2apk/game/Game.java");
            const normal=fs.readFileSync(srcPath,"utf8");
            const historical="raster==null?fixedY:raster[sample+1]&31";
            assert.equal(normal.split(historical).length,2);
            const altered=path.join(tmp,"Game.java"),mutantClasses=path.join(tmp,"mutants"),
                witness=path.join(tmp,"negative");
            fs.mkdirSync(mutantClasses);
            fs.writeFileSync(altered,normal.replace(historical,"fixedY"));
            fs.writeFileSync(witness,rows[0]+"\n");
            run(java,["-Xmx300m","-XX:ActiveProcessorCount=2","-m","jdk.compiler/com.sun.tools.javac.Main",
                "-source","8","-target","8","-cp",classes,"-d",mutantClasses,altered]);
            const output=run(java,["-Xmx96m","-cp",mutantClasses+path.delimiter+classes,
                "com.gba2apk.game.BrightnessYPhaseProbe",p.toString(16),witness]);
            assert.equal(output,fixtures(true).expected[0],"negative control must use the final BLDY for all lines");
            assert.notEqual(output,expected[0],"negative control must lose the historical BLDY");
        }
    }
    console.log("APKC_GBA_BRIGHTNESS_Y_PHASE_OK 128 cases 4915200 exact pixels per runtime");
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
