"use strict";
// Independent RGB555 ordinary OBJ plane enable and blending oracle. A live CPU store before the drawing
// cutoff affects this row; a store in HBlank first affects its successor.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
    path=require("node:path"),{execFileSync}=require("node:child_process");
const root=path.resolve(__dirname,"../.."),tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-obj-plane-phase-")),
    oracle=process.argv[2]&&path.resolve(process.argv[2]),java=process.env.JAVA_HOME?
        path.join(process.env.JAVA_HOME,"bin/java"):"java";
if(!oracle||process.argv.length!==3)throw new Error("usage: node detached-obj-plane-cpu-phase.js oracle");
const run=(bin,args)=>execFileSync(bin,args,{cwd:root,timeout:80000,encoding:"utf8",maxBuffer:4*1024*1024}).trim();
const src=d=>fs.readdirSync(d).filter(n=>n.endsWith(".java")).map(n=>path.join(d,n));
const probe=`
package com.gba2apk.game;
import java.nio.file.*;
public final class ObjPlaneProbe {
    private static final int IO=0x04000000, VRAM=0x06000000;
    public static void main(String[] args) throws Exception {
        if(!Program.NO_CARTRIDGE)throw new AssertionError("not detached");
        int addr=IO,p=Integer.parseUnsignedInt(args[0],16);
        for(String row:Files.readAllLines(Paths.get(args[1]))){
            String[] a=row.split(" ");
            int thumb=Integer.parseInt(a[0]),phase=Integer.parseInt(a[1]),cut=Integer.parseInt(a[2]);
            int kind=Integer.parseInt(a[3]),old=Integer.parseInt(a[4]),next=Integer.parseInt(a[5]);
            Game g=new Game(new byte[0]);
            if(g.rom.length!=0)throw new AssertionError("cartridge payload");
            g.wh(IO,0x100);g.wh(IO+8,0x0800);
            for(int i=0;i<16;i++)g.wh(VRAM+2*i,0x2121);
            g.wh(0x05000002,0x2010);g.wh(0x05000004,0x4108);
            g.wh(0x05000000,0x6208); // visible backdrop outside the indexed layer
            g.wh(IO+0x40,0x5c64);g.wh(IO+0x44,0x2848);
            g.wh(IO+0x48,1);g.wh(IO+0x4a,0x11);
            g.wh(0x05000202,0x6008);g.wh(IO+0x50,0x0100);g.wh(IO+0x52,0x1010);
            for(int i=0;i<128;i++)g.wh(0x07000000+i*8,0x0200);
            g.wh(0x07000000,40|(kind==1?0x0400:0));g.wh(0x07000002,0x8058);g.wh(0x07000004,512);
            for(int i=0;i<16;i++)for(int j=0;j<16;j++)
                g.wh(0x06014000+(i/4*32+i%4)*32+j*2,0x0101);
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
const transitions=[];
for(let kind=0;kind<3;kind++)for(const enabled of [false,true]){
    const base=0x0100|(kind===2?0x2000:0);
    transitions.push([kind,base|(enabled?0x1000:0),base|(enabled?0:0x1000)]);
}
function fixtures(){
    const rows=[],expected=[];
    for(let thumb=0;thumb<2;thumb++)for(let blank=0;blank<2;blank++)
    for(const [kind,old,next] of transitions){
        const cut=53;
        rows.push([thumb,blank,cut,kind,old,next].join(" "));
        let pixels="";
        for(let y=0;y<160;y++)for(let x=0;x<240;x++){
            const enabled=((y<cut+blank?old:next)&0x1000)!==0;
            const spriteTexel=y>=40&&y<72&&x>=88&&x<120&&x%2===0;
            const inWin0=kind===2&&y>=40&&y<72&&x>=92&&x<100;
            const bg=x&1?0x4108:0x2010;
            // Opaque texels occupy even X only (BG=0x2010). A 16:16
            // semitransparent sum makes these channels (24,0,31).
            pixels+=rgb(enabled&&spriteTexel&&!inWin0?(kind===1?0x7c18:0x6008):bg);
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
    const file=path.join(tmp,"ObjPlaneProbe.java");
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
        check(run(java,["-Xmx96m","-cp",classes,"com.gba2apk.game.ObjPlaneProbe",p.toString(16),matrix]),rows,expected,"detached JVM "+off);
    }
    console.log("APKC_GBA_OBJ_PLANE_CPU_SCANLINE_PHASE_OK 48 cases 1843200 exact pixels per runtime");
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
