"use strict";
// In mode 4 index zero is transparent, even when palette[0] is nonblack.
// Even components avoid RGB expansion rounding and isolate target selection.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
    path=require("node:path"),{execFileSync}=require("node:child_process");
const root=path.resolve(__dirname,"../.."),tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-bitmap-index-zero-alpha-")),
    oracle=process.argv[2]&&path.resolve(process.argv[2]),java=process.env.JAVA_HOME?
        path.join(process.env.JAVA_HOME,"bin/java"):"java";
if(!oracle||process.argv.length!==3)throw new Error("usage: node detached-bitmap-index-zero-alpha.js oracle");
const run=(bin,args)=>execFileSync(bin,args,{cwd:root,timeout:80000,encoding:"utf8",maxBuffer:8*1024*1024}).trim();
const src=d=>fs.readdirSync(d).filter(n=>n.endsWith(".java")).map(n=>path.join(d,n));
const probe=`
package com.gba2apk.game;
import java.nio.file.*;
public final class BitmapIndexZeroAlphaProbe {
    private static final int IO=0x04000000, VRAM=0x06000000;
    public static void main(String[] args) throws Exception {
        if(!Program.NO_CARTRIDGE)throw new AssertionError("not detached");
        int p=Integer.parseUnsignedInt(args[0],16);
        for(String row:Files.readAllLines(Paths.get(args[1]))){
            String[] a=row.split(" ");
            int thumb=Integer.parseInt(a[0]),phase=Integer.parseInt(a[1]),cut=Integer.parseInt(a[2]);
            int pattern=Integer.parseInt(a[3]),old=Integer.parseInt(a[4]),next=Integer.parseInt(a[5]);
            int addr=IO+0x50,width=240,height=160;
            Game g=new Game(new byte[0]);
            if(g.rom.length!=0)throw new AssertionError("cartridge payload");
            g.wh(IO,0x1464);g.wh(IO+0x0c,1);g.wh(IO+0x20,256);g.wh(IO+0x26,256);
            g.ww(IO+0x28,0x0ffffe00);g.ww(IO+0x2c,0);
            g.wh(0x05000000,0x6208);g.wh(0x05000002,pattern==0?0x0382:0x6208);g.wh(0x05000202,0x50d8);g.wh(IO+0x52,0x0808);
            for(int i=0;i<width*height;i+=2)g.wh(VRAM+i,pattern==0?0x0100:0x0001);
            for(int i=0;i<128;i++)g.wh(0x07000000+i*8,0x0200);
            g.wh(0x07000000,0x400|126);g.wh(0x07000002,0);g.wh(0x07000004,512);
            g.wh(0x07000008,0x400|126);g.wh(0x0700000a,236);g.wh(0x0700000c,512);
            for(int i=0;i<16;i++)g.wh(VRAM+0x14000+i*2,0x1111);
            g.wh(addr,old);
            g.stepFrame(20000);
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
const rgb=p=>[p&31,(p>>>5)&31,p>>>10].map(n=>n.toString(32)).join("");
const mix=(a,b)=>[0,5,10].reduce((out,k)=>out|((((a>>>k)&31)+((b>>>k)&31))>>1)<<k,0);
function fixtures(forceOpaque=false){
    const rows=[],expected=[];
    for(const thumb of [0,1])for(const pattern of [0,1])for(const bgSecond of [false,true])for(const cut of [126,129]){
        const first=bgSecond?0x0400:0x2000,then=first^0x2400,
            right=236;
        rows.push([thumb,1,cut,pattern,first,then].join(" "));
        let pixels="";
        for(let y=0;y<160;y++)for(let x=0;x<240;x++){
            const present=x>=2, nonzero=(x&1)!==pattern, opaque=present&&(nonzero||forceOpaque);
            const under=opaque&&nonzero&&pattern===0?0x0382:0x6208;
            const sprite=y>=126&&y<134&&(x<8||(x>=right&&x<right+8));
            const selectsBg=(y<=cut)===bgSecond;
            pixels+=rgb(!sprite?under:opaque===selectsBg?mix(0x50d8,under):0x50d8);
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
    const file=path.join(tmp,"BitmapIndexZeroAlphaProbe.java");
    fs.writeFileSync(file,probe);
    const {rows,expected}=fixtures();
    const mutant=fixtures(true).expected;
    assert.equal(mutant.filter((x,i)=>x!==expected[i]).length,rows.length);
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
        check(run(java,["-Xmx96m","-cp",classes,"com.gba2apk.game.BitmapIndexZeroAlphaProbe",p.toString(16),matrix]),rows,expected,"detached JVM "+off);
    }
    console.log("APKC_GBA_BITMAP_INDEX_ZERO_ALPHA_OK 32 cases 1228800 exact pixels per runtime");
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
