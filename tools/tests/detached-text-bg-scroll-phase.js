"use strict";
// Live text BG paired scroll writes, wrapped over short and long map axes.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
    path=require("node:path"),{execFileSync}=require("node:child_process");
const root=path.resolve(__dirname,"../.."),tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-text-scroll-")),
    oracle=process.argv[2]&&path.resolve(process.argv[2]),java=process.env.JAVA_HOME?
        path.join(process.env.JAVA_HOME,"bin/java"):"java";
if(!oracle||process.argv.length!==3)throw new Error("usage: node detached-text-bg-scroll-phase.js oracle");
const run=(bin,args)=>execFileSync(bin,args,{cwd:root,timeout:80000,encoding:"utf8",maxBuffer:8*1024*1024}).trim();
const src=d=>fs.readdirSync(d).filter(n=>n.endsWith(".java")).map(n=>path.join(d,n));
const probe=`
package com.gba2apk.game;
import java.nio.file.*;
public final class TextBgScrollPhaseProbe {
    private static final int IO=0x04000000, VRAM=0x06000000;
    public static void main(String[] args) throws Exception {
        if(!Program.NO_CARTRIDGE)throw new AssertionError("not detached");
        int p=Integer.parseUnsignedInt(args[0],16);
        for(String row:Files.readAllLines(Paths.get(args[1]))){
            String[] a=row.split(" ");
            int thumb=Integer.parseInt(a[0]),phase=Integer.parseInt(a[1]),cut=Integer.parseInt(a[2]);
            int size=Integer.parseInt(a[3]),oldH=Integer.parseInt(a[4]),oldV=Integer.parseInt(a[5]);
            int h=Integer.parseInt(a[6]),v=Integer.parseInt(a[7]);
            int addr=IO+0x10,next=h|(v<<16);
            Game g=new Game(new byte[0]);
            if(g.rom.length!=0)throw new AssertionError("cartridge payload");
            g.wh(IO,0x100);g.wh(IO+8,0x800|(size<<14));
            g.wh(IO+0x10,oldH);g.wh(IO+0x12,oldV);
            g.wh(0x05000000,0x6208);
            for(int bank=0;bank<4;bank++)for(int i=1;i<=3;i++)
                g.wh(0x05000000+(bank*16+i)*2,0x202+bank*0x403+i*0x401);
            for(int y=0;y<8;y++)for(int x=0;x<8;x+=4){
                int word=0;
                for(int n=0;n<4;n++)word|=((x+n+2*y)&3)<<(n*4);
                g.wh(VRAM+32+y*4+x/2,word);
            }
            int width=(size&1)!=0?64:32,height=(size&2)!=0?64:32;
            for(int y=0;y<height;y++)for(int x=0;x<width;x++){
                int block=(x/32)+(y/32)*(width/32);
                int entry=1|((x/32+2*(y/32))<<12)|(((x+3*y)&1)!=0?1024:0)|(((x/2+y/2)&1)!=0?2048:0);
                g.wh(VRAM+0x4000+block*2048+((y%32)*32+x%32)*2,entry);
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
                char ch=rgb==0x6208?'a':'!';
                for(int bank=0;bank<4;bank++)for(int i=1;i<=3;i++)
                    if(rgb==0x202+bank*0x403+i*0x401)ch=(char)('b'+bank*3+i-1);
                out.append(ch);
            }
            System.out.println(out);
        }
    }
}
`;
function fixtures(finalScrollOnly=false){
    const rows=[],expected=[];
    for(let thumb=0;thumb<2;thumb++)for(let blank=0;blank<2;blank++)
    for(let size=0;size<=3;size++)
    for(const [oh,ov,h,v] of [[0,0,255,253],[253,255,260,258],[510,507,3,4],[6,7,511,510]]){
        const cut=18;
        rows.push([thumb,blank,cut,size,oh,ov,h,v].join(" "));
        const width=(size&1)?512:256,height=(size&2)?512:256;
        let pixels="";
        for(let y=0;y<160;y++) for(let x=0;x<240;x++){
            const early=!finalScrollOnly&&y<cut+blank;
            const X=(x+(early?oh:h))%width,Y=(y+(early?ov:v))%height;
            const tx=X>>3,ty=Y>>3;
            const xx=(tx+3*ty)&1?7-(X&7):X&7,yy=(Math.floor(tx/2)+Math.floor(ty/2))&1?7-(Y&7):Y&7;
            const bank=(X>=256?1:0)+(Y>=256?2:0),i=(xx+2*yy)&3;
            pixels+=i?String.fromCharCode(97+bank*3+i):"a";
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
    const file=path.join(tmp,"TextBgScrollPhaseProbe.java");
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
        rom.writeUInt32LE(0xe5801000,off);rom.writeUInt32LE(0xeafffffe,off+4);
        rom.writeUInt16LE(0x6001,off+8);rom.writeUInt16LE(0xe7fe,off+10);
        fs.writeFileSync(cart,rom);
        fs.writeFileSync(profile,JSON.stringify({seeds:[p,p+9],relocations:[],observed:[]}));
        check(run(oracle,[cart,p.toString(16),matrix]),rows,expected,"mGBA "+off);
        run(process.execPath,["tools/recompiler.js",cart,"64","--profile",profile,"--java-dir",gen,"--no-cartridge","--audit",path.join(tmp,"audit"+off+".json")]);
        fs.unlinkSync(cart);fs.mkdirSync(classes);
        run(java,["-Xmx300m","-XX:ActiveProcessorCount=2","-m","jdk.compiler/com.sun.tools.javac.Main","-source","8","-target","8",
            "-d",classes,...src(gen),...src(path.join(root,"java/src/com/gba2apk/game")),file]);
        check(run(java,["-Xmx96m","-cp",classes,"com.gba2apk.game.TextBgScrollPhaseProbe",p.toString(16),matrix]),rows,expected,"detached JVM "+off);
        if(off===0x180){
            const srcPath=path.join(root,"java/src/com/gba2apk/game/Game.java");
            const normal=fs.readFileSync(srcPath,"utf8"), mutation="int scroll=raster==null?h|(v<<9):raster[line+bg];";
            assert.equal(normal.split(mutation).length,2);
            const altered=path.join(tmp,"Game.java"),mutantClasses=path.join(tmp,"mutants"),
                witness=path.join(tmp,"negative");
            fs.mkdirSync(mutantClasses);
            fs.writeFileSync(altered,normal.replace(mutation,"int scroll=h|(v<<9);"));
            fs.writeFileSync(witness,rows[0]+"\n");
            run(java,["-Xmx300m","-XX:ActiveProcessorCount=2","-m","jdk.compiler/com.sun.tools.javac.Main",
                "-source","8","-target","8","-cp",classes,"-d",mutantClasses,altered]);
            const output=run(java,["-Xmx96m","-cp",mutantClasses+path.delimiter+classes,
                "com.gba2apk.game.TextBgScrollPhaseProbe",p.toString(16),witness]);
            assert.equal(output,fixtures(true).expected[0],"negative control must show final scroll in old rows");
            assert.notEqual(output,expected[0],"negative control must lose the old scroll");
        }
    }
    console.log("APKC_GBA_TEXT_BG_SCROLL_SCANLINE_PHASE_OK 128 cases 4915200 exact pixels per runtime");
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
