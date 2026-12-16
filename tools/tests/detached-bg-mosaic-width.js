"use strict";
// Independent RGB555 BG horizontal mosaic width oracle. A live CPU store before the drawing
// cutoff affects this row; a store in HBlank first affects its successor.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
    path=require("node:path"),{execFileSync}=require("node:child_process");
const root=path.resolve(__dirname,"../.."),tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-bg-mosaic-width-")),
    oracle=process.argv[2]&&path.resolve(process.argv[2]),java=process.env.JAVA_HOME?
        path.join(process.env.JAVA_HOME,"bin/java"):"java";
if(!oracle||process.argv.length!==3)throw new Error("usage: node detached-bg-mosaic-width.js oracle");
const run=(bin,args)=>execFileSync(bin,args,{cwd:root,timeout:80000,encoding:"utf8",maxBuffer:8*1024*1024}).trim();
const src=d=>fs.readdirSync(d).filter(n=>n.endsWith(".java")).map(n=>path.join(d,n));
const probe=`
package com.gba2apk.game;
import java.nio.file.*;
public final class BgMosaicWidthProbe {
    private static final int IO=0x04000000, VRAM=0x06000000;
    private static int indexAt(int x){return x%13==0?0:1+x%7;}
    public static void main(String[] args) throws Exception {
        if(!Program.NO_CARTRIDGE)throw new AssertionError("not detached");
        int p=Integer.parseUnsignedInt(args[0],16);
        for(String row:Files.readAllLines(Paths.get(args[1]))){
            String[] a=row.split(" ");
            int thumb=Integer.parseInt(a[0]),phase=Integer.parseInt(a[1]),cut=Integer.parseInt(a[2]);
            int kind=Integer.parseInt(a[3]),old=Integer.parseInt(a[4]),next=Integer.parseInt(a[5]);
            Game g=new Game(new byte[0]);
            if(g.rom.length!=0)throw new AssertionError("cartridge payload");
            int mode=kind==0||kind==3?0:kind==1?2:4,mosaic=kind!=3?0x40:0;
            g.wh(0x05000000,0x6208);
            for(int i=1;i<=7;i++)g.wh(0x05000000+i*2,i*0x421);
            if(mode==0){
                g.wh(IO+8,0x900|mosaic);
                g.wh(IO+0x10,3);
                for(int t=0;t<13;t++)for(int y=0;y<8;y++)for(int x=0;x<8;x+=4){
                    int u=t*8+x;
                    g.wh(VRAM+t*32+y*4+x/2,indexAt(u)|(indexAt(u+1)<<4)|(indexAt(u+2)<<8)|(indexAt(u+3)<<12));
                }
                for(int i=0;i<1024;i++)g.wh(VRAM+0x4800+2*i,i%32%13);
            }else{
                g.wh(IO+12,(mode==2?0x900:0)|mosaic);
                g.wh(IO+0x20,256);g.wh(IO+0x26,0);g.ww(IO+0x28,3<<8);
                if(mode==2){
                    for(int t=0;t<13;t++)for(int y=0;y<8;y++)for(int x=0;x<8;x+=2){
                        int u=t*8+x;
                        g.wh(VRAM+t*64+y*8+x,indexAt(u)|(indexAt(u+1)<<8));
                    }
                    for(int i=0;i<256;i+=2)g.wh(VRAM+0x4800+i,i%16%13|(((i+1)%16%13)<<8));
                }else for(int x=0;x<240;x+=2)g.wh(VRAM+x,indexAt(x)|(indexAt(x+1)<<8));
            }
            g.wh(IO,(mode==0?0x100:0x400)|mode);g.wh(IO+0x4c,0x300|(old-1));
            g.stepFrame(20000);
            final boolean[] written={false};
            g.blockObserver=key->{
                if(written[0]||g.rh(IO+6)!=cut||((g.rh(IO+4)>>>1)&1)!=phase)return;
                written[0]=true;
                int saved=g.R[15],state=g.CPSR,site=p+8*thumb;
                g.CPSR=0xa00000df|(thumb==1?32:0);g.R[15]=site;
                g.R[0]=IO+0x4c;g.R[1]=0x300|(next-1);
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
function fixtures(){
    const rows=[],expected=[],stock=[];
    for(let thumb=0;thumb<2;thumb++)for(let blank=0;blank<2;blank++)
    for(let kind=0;kind<4;kind++)for(const [old,next] of [[1,3],[2,7],[16,2]]){
        const cut=55;
        rows.push([thumb,blank,cut,kind,old,next].join(" "));
        let pixels="", pinned="";
        for(let y=0;y<160;y++)for(let x=0;x<240;x++){
            const width=kind===3?1:y<cut+blank?old:next;
            function sample(size){
                const sampled=3+x-x%size;
                const src=kind===1?sampled%128:kind===0||kind===3?sampled%256:sampled;
                const u=kind===2?src:(Math.floor(src/8)%13)*8+(src%8);
                const seen=kind===1&&sampled>=128||kind===2&&sampled>=240||u%13===0?0:1+(u%7);
                return rgb(seen?seen*0x421:0x6208);
            }
            pixels+=sample(width);
            // Pinned software mode 2 decrements its width and then
            // requires >1 before choosing the mosaic renderer. Keep
            // this exact oracle exception separate from the GBA model.
            pinned+=sample(kind===1&&width===2?1:width);
        }
        expected.push(pixels);stock.push(pinned);
    }
    return {rows,expected,stock};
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
    const file=path.join(tmp,"BgMosaicWidthProbe.java");
    fs.writeFileSync(file,probe);
    const {rows,expected,stock}=fixtures();
    assert.equal(stock.filter((pixels,i)=>pixels!==expected[i]).length,8);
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
        check(run(oracle,[cart,p.toString(16),matrix]),rows,stock,"stock mGBA "+off);
        run(process.execPath,["tools/recompiler.js",cart,"64","--profile",profile,"--java-dir",gen,"--no-cartridge","--audit",path.join(tmp,"audit"+off+".json")]);
        fs.unlinkSync(cart);fs.mkdirSync(classes);
        run(java,["-Xmx300m","-XX:ActiveProcessorCount=2","-m","jdk.compiler/com.sun.tools.javac.Main","-source","8","-target","8",
            "-d",classes,...src(gen),...src(path.join(root,"java/src/com/gba2apk/game")),file]);
        check(run(java,["-Xmx96m","-cp",classes,"com.gba2apk.game.BgMosaicWidthProbe",p.toString(16),matrix]),rows,expected,"detached JVM "+off);
    }
    console.log("APKC_GBA_BG_MOSAIC_WIDTH_CPU_SCANLINE_PHASE_OK 96 cases, 80 shared frames, 16 exact pinned mode-2 width-2 disagreements (not hardware proof)");
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
