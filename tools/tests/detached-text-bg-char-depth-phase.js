"use strict";
// Live text BG character base and 4/8bpp depth writes.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
    path=require("node:path"),{execFileSync}=require("node:child_process");
const root=path.resolve(__dirname,"../.."),tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-text-char-depth-")),
    oracle=process.argv[2]&&path.resolve(process.argv[2]),java=process.env.JAVA_HOME?
        path.join(process.env.JAVA_HOME,"bin/java"):"java";
if(!oracle||process.argv.length!==3)throw new Error("usage: node detached-text-bg-char-depth-phase.js oracle");
const run=(bin,args)=>execFileSync(bin,args,{cwd:root,timeout:80000,encoding:"utf8",maxBuffer:12*1024*1024}).trim();
const src=d=>fs.readdirSync(d).filter(n=>n.endsWith(".java")).map(n=>path.join(d,n));
const probe=`
package com.gba2apk.game;
import java.nio.file.*;
public final class TextBgCharDepthPhaseProbe {
    private static final int IO=0x04000000, VRAM=0x06000000;
    public static void main(String[] args) throws Exception {
        if(!Program.NO_CARTRIDGE)throw new AssertionError("not detached");
        int p=Integer.parseUnsignedInt(args[0],16);
        for(String row:Files.readAllLines(Paths.get(args[1]))){
            String[] a=row.split(" ");
            int thumb=Integer.parseInt(a[0]),phase=Integer.parseInt(a[1]),cut=Integer.parseInt(a[2]);
            int old=Integer.parseInt(a[3]),next=Integer.parseInt(a[4]),addr=IO+8;
            Game g=new Game(new byte[0]);
            if(g.rom.length!=0)throw new AssertionError("cartridge payload");
            g.wh(IO,0x100);g.wh(addr,old);
            for(int i=0;i<256;i++)g.wh(0x05000000+i*2,0x200+i);
            for(int bank=0;bank<4;bank++)for(int i=0;i<64;i+=2){
                int b=(bank+1)<<4,lo=b|((i+i/8)%8),hi=b|((i+1+i/8)%8);
                g.wh(VRAM+bank*0x4000+i,lo|(hi<<8));
            }
            for(int y=0;y<32;y++)for(int x=0;x<32;x++){
                int entry=((x+2*y)%4)<<12;
                if((x&1)!=0)entry|=1024;
                if((y&1)!=0)entry|=2048;
                g.wh(VRAM+0xf800+(y*32+x)*2,entry);
            }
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
                out.append((char)('!'+(rgb>=0x200&&rgb<=0x2ff?rgb-0x200:0x100)));
            }
            System.out.println(out);
        }
    }
}
`;
function fixtures(finalConfigOnly=false){
    const rows=[],expected=[];
    const configs=[[0,0,3,1],[3,1,0,0],[1,0,2,0],[2,1,1,1],[0,0,0,1],[2,1,2,0],[3,0,1,1],[1,1,3,0]];
    for(let thumb=0;thumb<2;thumb++)for(let blank=0;blank<2;blank++)
    for(const cut of [11,24])for(const [oldBank,oldDepth,newBank,newDepth] of configs){
        rows.push([thumb,blank,cut,0x1f00+oldBank*4+oldDepth*128,0x1f00+newBank*4+newDepth*128].join(" "));
        let pixels="";
        for(let y=0;y<160;y++) for(let x=0;x<240;x++){
            const early=!finalConfigOnly&&y<cut+blank, bank=early?oldBank:newBank, deep=early?oldDepth:newDepth;
            const tx=x>>3,ty=y>>3;
            const xx=tx&1?7-(x&7):x&7,yy=ty&1?7-(y&7):y&7;
            let idx;
            if(deep) idx=(bank+1)*16+(yy*8+xx+yy)%8;
            else if(xx&1) idx=((tx+2*ty)%4)*16+bank+1;
            else {
                const n=yy*4+(xx>>1), low=(n+Math.floor(n/8))%8;
                idx=low===0?0:((tx+2*ty)%4)*16+low;
            }
            pixels+=String.fromCharCode(33+idx);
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
            mismatches.push({args:rows[i],x:at%240,y:Math.floor(at/240),actual:got[i][at],expected:expected[i][at]});
            break;
        }
    }
    assert.equal(mismatches.length,0,label+" "+JSON.stringify(mismatches));
}
try{
    const file=path.join(tmp,"TextBgCharDepthPhaseProbe.java");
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
        check(run(java,["-Xmx96m","-cp",classes,"com.gba2apk.game.TextBgCharDepthPhaseProbe",p.toString(16),matrix]),rows,expected,"detached JVM "+off);
        if(off===0x180){
            const srcPath=path.join(root,"java/src/com/gba2apk/game/Game.java");
            const normal=fs.readFileSync(srcPath,"utf8");
            const bank="(raster[line+MOSAIC_CHAR_SAMPLE]>>>(8+2*bg))&3:(cfg>>>2)&3";
            const deep="sampled?(raster[line+MOSAIC_CHAR_SAMPLE]&(1<<(16+bg)))!=0:(cfg&128)!=0";
            for(const marker of [bank,deep]) assert.equal(normal.split(marker).length,2);
            const altered=path.join(tmp,"Game.java"),mutantClasses=path.join(tmp,"mutants"),
                witness=path.join(tmp,"negative");
            fs.mkdirSync(mutantClasses);
            fs.writeFileSync(altered,normal.replace(bank,"(cfg>>>2)&3:(cfg>>>2)&3").replace(deep,"(cfg&128)!=0"));
            fs.writeFileSync(witness,rows[0]+"\n");
            run(java,["-Xmx300m","-XX:ActiveProcessorCount=2","-m","jdk.compiler/com.sun.tools.javac.Main",
                "-source","8","-target","8","-cp",classes,"-d",mutantClasses,altered]);
            const output=run(java,["-Xmx96m","-cp",mutantClasses+path.delimiter+classes,
                "com.gba2apk.game.TextBgCharDepthPhaseProbe",p.toString(16),witness]);
            assert.equal(output,fixtures(true).expected[0],"negative control must show final character config in old rows");
            assert.notEqual(output,expected[0],"negative control must lose the old character config");
        }
    }
    console.log("APKC_GBA_TEXT_BG_CHAR_DEPTH_SCANLINE_PHASE_OK 128 cases 4915200 exact pixels per runtime");
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
