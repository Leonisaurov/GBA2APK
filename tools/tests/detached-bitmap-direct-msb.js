"use strict";
// A translated CPU store changes a bitmap pixel in modes 3/5. Bit 15 survives
// VRAM readback but does not make the pixel transparent or alter alpha math.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
    path=require("node:path"),{execFileSync}=require("node:child_process");
const root=path.resolve(__dirname,"../.."),tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-bitmap-direct-msb-")),
    oracle=process.argv[2]&&path.resolve(process.argv[2]),java=process.env.JAVA_HOME?
        path.join(process.env.JAVA_HOME,"bin/java"):"java";
if(!oracle||process.argv.length!==3)throw new Error("usage: node detached-bitmap-direct-msb.js oracle");
const run=(bin,args)=>execFileSync(bin,args,{cwd:root,timeout:80000,encoding:"utf8",maxBuffer:8*1024*1024}).trim();
const src=d=>fs.readdirSync(d).filter(n=>n.endsWith(".java")).map(n=>path.join(d,n));
const probe=`
package com.gba2apk.game;
import java.nio.file.*;
public final class BitmapDirectMsbProbe {
    private static final int IO=0x04000000, VRAM=0x06000000;
    public static void main(String[] args) throws Exception {
        if(!Program.NO_CARTRIDGE)throw new AssertionError("not detached");
        int p=Integer.parseUnsignedInt(args[0],16);
        for(String row:Files.readAllLines(Paths.get(args[1]))){
            String[] a=row.split(" ");
            int thumb=Integer.parseInt(a[0]),phase=Integer.parseInt(a[1]),cut=Integer.parseInt(a[2]);
            int kind=Integer.parseInt(a[3]),old=Integer.parseInt(a[4]),next=Integer.parseInt(a[5]);
            int mode=kind==0?3:5,page=kind==2?0xa000:0,width=mode==3?240:160;
            int addr=VRAM+page+2*(3*width+9);
            Game g=new Game(new byte[0]);
            if(g.rom.length!=0)throw new AssertionError("cartridge payload");
            g.wh(IO,0x1460|mode|(page!=0?16:0));g.wh(IO+0x0c,1);
            g.wh(IO+0x20,0);g.wh(IO+0x22,0);g.wh(IO+0x24,0);g.wh(IO+0x26,0);
            g.ww(IO+0x28,9<<8);g.ww(IO+0x2c,3<<8);
            g.wh(0x05000000,0x6208);g.wh(0x05000202,0x50d8);
            g.wh(IO+0x50,0x0400);g.wh(IO+0x52,0x0808);
            g.wh(addr-2,0x3def);g.wh(addr+2,0x3def);
            for(int i=0;i<128;i++)g.wh(0x07000000+i*8,0x0200);
            g.wh(0x07000000,0x400|42);g.wh(0x07000002,0x8000|60);g.wh(0x07000004,512);
            for(int i=0;i<256;i++)g.wh(VRAM+0x14000+i*2,0x1111);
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
            if(g.rh(addr)!=next)throw new AssertionError("VRAM must keep all sixteen bits: "+row);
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
function fixtures(){
    const rows=[],expected=[];let transparencyNegative=0;
    for(const thumb of [0,1])for(const phase of [0,1])for(const kind of [0,1,2])
    for(const [old,next] of [[0,0x8000],[0x8000,0],[0x0382,0xf210],[0xf210,0x0382]]){
        const cut=49;
        rows.push([thumb,phase,cut,kind,old,next].join(" "));
        let pixels="",wrong="";
        for(let y=0;y<160;y++)for(let x=0;x<240;x++){
            const raw=y<cut+phase?old:next,bg=raw&0x7fff;
            const obj=y>=42&&y<74&&x>=60&&x<92;
            pixels+=rgb(obj?mix(0x50d8,bg):bg);
            // Negative: a source RGB1555 interpretation makes MSB-tagged
            // pixels disappear and erroneously leaves the semi-transparent OBJ solid.
            wrong+=rgb(raw&0x8000?(obj?0x50d8:0x6208):obj?mix(0x50d8,bg):bg);
        }
        if(wrong!==pixels)transparencyNegative++;
        expected.push(pixels);
    }
    assert.equal(transparencyNegative,rows.length,"wrong alpha interpretation must change each frame");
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
    const file=path.join(tmp,"BitmapDirectMsbProbe.java");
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
        check(run(oracle,[cart,p.toString(16),matrix]),rows,expected,"stock mGBA "+off);
        run(process.execPath,["tools/recompiler.js",cart,"64","--profile",profile,"--java-dir",gen,"--no-cartridge","--audit",path.join(tmp,"audit"+off+".json")]);
        fs.unlinkSync(cart);fs.mkdirSync(classes);
        run(java,["-Xmx300m","-XX:ActiveProcessorCount=2","-m","jdk.compiler/com.sun.tools.javac.Main","-source","8","-target","8",
            "-d",classes,...src(gen),...src(path.join(root,"java/src/com/gba2apk/game")),file]);
        check(run(java,["-Xmx96m","-cp",classes,"com.gba2apk.game.BitmapDirectMsbProbe",p.toString(16),matrix]),rows,expected,"detached JVM "+off);
    }
    console.log("APKC_GBA_BITMAP_DIRECT_MSB_OK 96 cases 3686400 exact pixels per runtime");
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
