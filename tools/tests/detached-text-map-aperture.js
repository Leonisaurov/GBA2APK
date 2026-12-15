"use strict";
// Text screen-map halfword selection across the BG/OBJ VRAM boundary.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
    path=require("node:path"),{execFileSync}=require("node:child_process");
const root=path.resolve(__dirname,"../.."),tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-text-map-aperture-")),
    oracle=process.argv[2]&&path.resolve(process.argv[2]),java=process.env.JAVA_HOME?
        path.join(process.env.JAVA_HOME,"bin/java"):"java";
if(!oracle||process.argv.length!==3)throw new Error("usage: node detached-text-map-aperture.js oracle");
const run=(bin,args)=>execFileSync(bin,args,{cwd:root,timeout:120000,encoding:"utf8",maxBuffer:64*1024*1024}).trim();
const src=d=>fs.readdirSync(d).filter(n=>n.endsWith(".java")).map(n=>path.join(d,n));
const probe=`
package com.gba2apk.game;
import java.nio.file.*;
public final class TextMapApertureProbe {
    private static final int IO=0x04000000, VRAM=0x06000000;
    public static void main(String[] args) throws Exception {
        if(!Program.NO_CARTRIDGE)throw new AssertionError("not detached");
        int p=Integer.parseUnsignedInt(args[0],16);
        for(String row:Files.readAllLines(Paths.get(args[1]))){
            String[] a=row.split(" ");
            int thumb=Integer.parseInt(a[0]),phase=Integer.parseInt(a[1]),cut=Integer.parseInt(a[2]);
            int mode=Integer.parseInt(a[3]),bg=Integer.parseInt(a[4]),size=Integer.parseInt(a[5]),
                bank=Integer.parseInt(a[6]),deep=Integer.parseInt(a[7]),selected=Integer.parseInt(a[8]);
            int addr=IO+8+2*(selected==1?bg:bg^1),cfg=(size<<14)|(deep<<7)|4,next=cfg|(bank<<8);
            Game g=new Game(new byte[0]);
            if(g.rom.length!=0)throw new AssertionError("cartridge payload");
            g.wh(IO+8+2*bg,cfg|0x1000);
            g.wh(IO+0x10+4*bg,192);g.wh(IO+0x12+4*bg,192);
            g.wh(IO,mode|(0x100<<bg));
            for(int block=0;block<=34;block++){
                int tile=block<3?10+block:block>=29?block-26:1;
                for(int j=0;j<0x800;j+=2)g.wh(VRAM+block*0x800+j,tile);
            }
            for(int n=1;n<=12;n++){
                g.wh(0x05000000+2*n,(0x421*n)&0x7fff);
                int bytes=deep==1?64:32, fill=deep==1?n*257:n*4369;
                for(int j=0;j<bytes;j+=2)g.wh(VRAM+0x4000+bytes*n+j,fill);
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
            for(int v:g.pixels()){
                int rgb=(v>>>19&31)|((v>>>11&31)<<5)|((v>>>3&31)<<10);
                for(int shift=0;shift<=10;shift+=5)out.append("0123456789abcdefghijklmnopqrstuv".charAt((rgb>>>shift)&31));
            }
            System.out.println(out);
        }
    }
}
`;
const pixel=n=>[0,5,10].map(s=>(n>>>s&31).toString(32)).join("");
function fixtures(){
    const rows=[],expected=[],wrapped=[];
    const tile=block=>block<3?10+block:block>=29?block-26:1;
    const colors=Array.from({length:13},(_,n)=>pixel((0x421*n)&0x7fff));
    // Sample all size geometries, neighboring screen bases, HDraw/HBlank, a
    // write to the non-selected BG, and ordinary BG2/3 vs mode 1 BG0/1.
    for(let thumb=0;thumb<2;thumb++)for(let blank=0;blank<2;blank++)
    for(const [mode,bg] of [[0,2],[0,3],[1,0],[1,1]])
    for(const [size,bank,selected] of [[0,31,1],[1,31,1],[2,31,1],
        [3,29,1],[3,30,1],[3,31,1],[3,31,0]])
    for(let deep=0;deep<2;deep++){
        const cut=blank?89:21,change=selected?cut+blank:160;
        rows.push([thumb,blank,cut,mode,bg,size,bank,deep,selected].join(" "));
        let a="",b="";
        for(let y=0;y<160;y++)for(let x=0;x<240;x++){
            const offset=(size&1&&x>=64?1:0)+(size&2&&y>=64?(size&1?2:1):0);
            const block=(y<change?16:bank)+offset;
            a+=colors[tile(block)];
            b+=colors[tile(block&31)];
        }
        expected.push(a);wrapped.push(b);
    }
    return {rows,expected,wrapped};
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
    assert.equal(mismatches.length,0,label+" "+JSON.stringify(mismatches.slice(0,8)));
}
try{
    const file=path.join(tmp,"TextMapApertureProbe.java");
    fs.writeFileSync(file,probe);
    const {rows,expected,wrapped}=fixtures();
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
        check(run(java,["-Xmx96m","-cp",classes,"com.gba2apk.game.TextMapApertureProbe",p.toString(16),matrix]),rows,process.env.TEXT_MAP_BASELINE?wrapped:expected,"detached JVM "+off);
    }
    assert.equal(wrapped.filter((s,i)=>s!==expected[i]).length,160);
    console.log(process.env.TEXT_MAP_BASELINE?
        "APKC_GBA_TEXT_MAP_BASELINE_WRAPS 320/448 cases disagree with stock at the boundary":
        "APKC_GBA_TEXT_MAP_APERTURE_OK 448 cases 17203200 exact pixels per runtime");
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
