"use strict";
// Independent RGB555 oracle for one-shot HBlank DMA into live BG/OBJ PRAM.
// CPU arms DMA on a visible row; its HBlank first colors the following row.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
    path=require("node:path"),{execFileSync}=require("node:child_process");
const root=path.resolve(__dirname,"../.."),tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-dma-pram-pixels-")),
    oracle=process.argv[2]&&path.resolve(process.argv[2]),java=process.env.JAVA_HOME?
        path.join(process.env.JAVA_HOME,"bin/java"):"java";
if(!oracle||process.argv.length!==3)throw new Error("usage: node detached-dma-pram-pixels.js oracle");
const run=(bin,args)=>execFileSync(bin,args,{cwd:root,timeout:80000,encoding:"utf8",maxBuffer:8*1024*1024}).trim();
const src=d=>fs.readdirSync(d).filter(n=>n.endsWith(".java")).map(n=>path.join(d,n));
const probe=`
package com.gba2apk.game;
import java.nio.file.*;
public final class DmaPramPixelsProbe {
    private static final int IO=0x04000000, VRAM=0x06000000;
    public static void main(String[] args) throws Exception {
        if(!Program.NO_CARTRIDGE)throw new AssertionError("not detached");
        int p=Integer.parseUnsignedInt(args[0],16);
        for(String row:Files.readAllLines(Paths.get(args[1]))){
            String[] a=row.split(" ");
            int thumb=Integer.parseInt(a[0]),cut=Integer.parseInt(a[1]),ch=Integer.parseInt(a[2]),
                word=Integer.parseInt(a[3]),obj=Integer.parseInt(a[4]),reverse=Integer.parseInt(a[5]);
            int dma=IO+0xb0+12*ch,addr=dma+10,pal=0x05000004+0x200*obj,source=0x02000700,next=0xa000|(word<<10);
            int bg0=0x121e,bg1=0x220d,ob0=0x11ef,ob1=0x445a,next0=0x16be,next1=0x62f3;
            Game g=new Game(new byte[0]);
            if(g.rom.length!=0)throw new AssertionError("cartridge payload");
            g.wh(IO,0x1160);g.wh(IO+8,0x1000);g.wh(0x05000000,0x6208);
            if(reverse!=0){
                int a0=obj==1?ob0:bg0,b0=obj==1?ob1:bg1;
                if(obj==1){ob0=next0;if(word!=0)ob1=next1;}
                else{bg0=next0;if(word!=0)bg1=next1;}
                next0=a0;next1=b0;
            }
            g.wh(0x05000004,bg0);g.wh(0x05000006,bg1);g.wh(0x05000204,ob0);g.wh(0x05000206,ob1);
            for(int i=0;i<16;i++){g.wh(VRAM+2*i,0x0032);g.wh(VRAM+0x10000+2*i,0x0032);}
            for(int i=0;i<128;i++)g.wh(0x07000000+i*8,0x0200);
            g.wh(0x07000000,40);g.wh(0x07000002,83);g.wh(0x07000004,0);
            g.ww(source,next0|(next1<<16));
            g.ww(dma,source);g.ww(dma+4,pal);g.wh(dma+8,1);
            g.stepFrame(20000);
            final boolean[] written={false};
            g.blockObserver=key->{
                if(written[0]||g.rh(IO+6)!=cut||(g.rh(IO+4)&2)!=0)return;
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
function fixtures(){
    const rows=[],expected=[],BG=[0x121e,0x220d],OBJ=[0x11ef,0x445a],UPDATED=[0x16be,0x62f3];
    for(const thumb of [0,1])for(const ch of [0,3])for(const word of [0,1])for(const obj of [0,1])
    for(const reverse of [0,1])for(const cut of [42,45]){
        rows.push([thumb,cut,ch,word,obj,reverse].join(" "));
        let pixels="";
        for(let y=0;y<160;y++)for(let x=0;x<240;x++){
            const lane=(x-83)&3,hasObj=x>=83&&x<91&&y>=40&&y<48&&lane<2;
            const hasBg=(x&3)<2,color=hasObj?lane:x&3;
            if(!hasObj&&!hasBg){pixels+=rgb(0x6208);continue;}
            const changed=((y>cut)!==!!reverse)&&obj===Number(hasObj)&&color<=word;
            pixels+=rgb(changed?UPDATED[color]:(hasObj?OBJ[color]:BG[color]));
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
    const file=path.join(tmp,"DmaPramPixelsProbe.java");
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
        check(run(java,["-Xmx96m","-cp",classes,"com.gba2apk.game.DmaPramPixelsProbe",p.toString(16),matrix]),rows,expected,"detached JVM "+off);
    }
    console.log("APKC_GBA_DMA_HBLANK_PRAM_PIXELS_OK 128 cases 4915200 exact pixels per runtime");
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
