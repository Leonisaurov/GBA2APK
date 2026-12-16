"use strict";
// Independent RGB555 mode-0 text / mode-2 affine crossing oracle. A live CPU store before the drawing
// cutoff affects this row; a store in HBlank first affects its successor.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
    path=require("node:path"),{execFileSync}=require("node:child_process");
const root=path.resolve(__dirname,"../.."),tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-text-affine-crossing-")),
    oracle=process.argv[2]&&path.resolve(process.argv[2]),java=process.env.JAVA_HOME?
        path.join(process.env.JAVA_HOME,"bin/java"):"java";
if(!oracle||process.argv.length!==3)throw new Error("usage: node detached-text-affine-crossing.js oracle");
const run=(bin,args)=>execFileSync(bin,args,{cwd:root,timeout:80000,encoding:"utf8",maxBuffer:8*1024*1024}).trim();
const src=d=>fs.readdirSync(d).filter(n=>n.endsWith(".java")).map(n=>path.join(d,n));
const probe=`
package com.gba2apk.game;
import java.nio.file.*;
public final class AffineTextCrossingProbe {
    private static final int IO=0x04000000, VRAM=0x06000000;
    public static void main(String[] args) throws Exception {
        if(!Program.NO_CARTRIDGE)throw new AssertionError("not detached");
        int p=Integer.parseUnsignedInt(args[0],16);
        for(String row:Files.readAllLines(Paths.get(args[1]))){
            String[] a=row.split(" ");
            int thumb=Integer.parseInt(a[0]),phase=Integer.parseInt(a[1]),cut=Integer.parseInt(a[2]);
            int kind=Integer.parseInt(a[3]),old=Integer.parseInt(a[4]),next=Integer.parseInt(a[5]);
            Game g=new Game(new byte[0]);
            if(g.rom.length!=0)throw new AssertionError("cartridge payload");
            boolean cursor=kind>=4;
            int selected=kind&1,bits=cursor?0x400<<selected:0xc00;
            int wrap=kind&1,front=kind>>1;
            g.wh(0x05000000,0x6208);
            g.wh(0x05000002,0x001f);
            g.wh(0x05000006,0x03e0);
            g.wh(0x05000008,0x7c00);
            g.wh(IO+0x0c,0x0c08|(wrap<<13)|front);
            g.wh(IO+0x0e,0x2d8c|(front^1));
            for(int bg=0x20;bg<=0x30;bg+=0x10){
                g.wh(IO+bg,0x0100);g.wh(IO+bg+6,0);
                g.ww(IO+bg+8,bg==0x20?(-8<<8):0);
            }
            for(int n=0;n<64;n+=2){
                g.wh(VRAM+0x8000+n,0x0301);
                g.wh(VRAM+0xc000+n,0x0404);
            }
            for(int n=0;n<2048;n+=2){
                g.wh(VRAM+0x6000+n,0);
                g.wh(VRAM+0x6800+n,0);
            }
            if(cursor){
                for(int i=1;i<=8;i++)g.wh(0x05000000+i*2,i*0x421);
                int bg=0x20+16*selected,cfg=0xc+2*selected;
                int chr=selected==0?0x8000:0xc000;
                g.wh(IO+cfg,selected==0?0x2c88:0x2d8c);
                g.wh(IO+bg+6,kind>=6?0x300:0x100);
                g.ww(IO+bg+8,0);
                for(int n=0;n<64;n+=2)g.wh(VRAM+chr+n,(1+n/8)*0x0101);
            }
            g.wh(IO,bits|old);
            g.stepFrame(20000);
            final boolean[] written={false};
            g.blockObserver=key->{
                if(written[0]||g.rh(IO+6)!=cut||((g.rh(IO+4)>>>1)&1)!=phase)return;
                written[0]=true;
                int saved=g.R[15],state=g.CPSR,site=p+8*thumb;
                g.CPSR=0xa00000df|(thumb==1?32:0);g.R[15]=site;
                g.R[0]=IO;g.R[1]=bits|next;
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
// In the cursor matrix, a single BG2/3 remains enabled while mode 0 draws
// its text tiles. Rows of the later affine tile carry distinct colors.
const cursor=process.env.GBA_AFFINE_MODE0_CURSOR==="1";
function fixtures(){
    const rows=[],expected=[];
    for(let thumb=0;thumb<2;thumb++)for(let blank=0;blank<2;blank++)
    for(let kind=cursor?4:0;kind<(cursor?8:4);kind++)for(const [old,next] of [[0,2],[2,0],[0,0],[2,2]]){
        const cut=67;
        rows.push([thumb,blank,cut,kind,old,next].join(" "));
        let pixels="";
        for(let y=0;y<160;y++)for(let x=0;x<240;x++){
            const mode=y<cut+blank?old:next;
            const foreground=kind>>1,wrap=kind&1;
            if(cursor){
                const edge=cut+blank,slope=kind>=6?3:1;
                const active=(old===2?Math.min(edge,y):0)+(next===2?Math.max(0,y-edge):0);
                const texel=mode===2?active*slope:y;
                pixels+=rgb((1+texel%8)*0x421);
                continue;
            }
            let color=0x7c00;
            if(!foreground){
                if(mode===0&&x%2===0)color=x%4===0?0x001f:0x03e0;
                if(mode===2&&(wrap||x>=8&&x<136))color=x%2===0?0x001f:0x03e0;
            }
            pixels+=rgb(color);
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
    const file=path.join(tmp,"AffineTextCrossingProbe.java");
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
        check(run(java,["-Xmx96m","-cp",classes,"com.gba2apk.game.AffineTextCrossingProbe",p.toString(16),matrix]),rows,expected,"detached JVM "+off);
    }
    console.log((cursor?"APKC_GBA_MODE0_PAUSES_AFFINE_CURSOR_OK":"APKC_GBA_TEXT_AFFINE_CROSSING_OCCLUSION_WRAP_OK")+" 128 cases 4915200 exact pixels per runtime");
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
