"use strict";
// Independent RGB555 semi-transparent OBJ precedence and blend oracle. A live CPU store before the drawing
// cutoff affects this row; a store in HBlank first affects its successor.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
    path=require("node:path"),{execFileSync}=require("node:child_process");
const root=path.resolve(__dirname,"../.."),tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-obj-semi-phase-")),
    oracle=process.argv[2]&&path.resolve(process.argv[2]),java=process.env.JAVA_HOME?
        path.join(process.env.JAVA_HOME,"bin/java"):"java";
if(!oracle||process.argv.length!==3)throw new Error("usage: node detached-obj-semi-cpu-phase.js oracle");
const run=(bin,args)=>execFileSync(bin,args,{cwd:root,timeout:80000,encoding:"utf8",maxBuffer:8*1024*1024}).trim();
const src=d=>fs.readdirSync(d).filter(n=>n.endsWith(".java")).map(n=>path.join(d,n));
const probe=`
package com.gba2apk.game;
import java.nio.file.*;
public final class ObjSemiProbe {
    private static final int IO=0x04000000, VRAM=0x06000000;
    public static void main(String[] args) throws Exception {
        if(!Program.NO_CARTRIDGE)throw new AssertionError("not detached");
        int addr=IO+0x50,p=Integer.parseUnsignedInt(args[0],16);
        for(String row:Files.readAllLines(Paths.get(args[1]))){
            String[] a=row.split(" ");
            int thumb=Integer.parseInt(a[0]),phase=Integer.parseInt(a[1]),cut=Integer.parseInt(a[2]);
            int kind=Integer.parseInt(a[3]),old=Integer.parseInt(a[4]),next=Integer.parseInt(a[5]);
            Game g=new Game(new byte[0]);
            if(g.rom.length!=0)throw new AssertionError("cartridge payload");
            g.wh(0x05000000,0x6208);
            g.wh(0x05000002,0x2010);g.wh(0x05000004,0x4108);
            g.wh(0x05000202,0x5fc4);g.wh(0x05000204,0x01dc);
            g.wh(IO,0x1140|(kind!=0?0x2000:0));g.wh(IO+8,0x0802);
            for(int i=0;i<16;i++)g.wh(VRAM+2*i,0x2121);
            g.wh(IO+0x40,0x686a);g.wh(IO+0x44,0x2c3c);
            g.wh(IO+0x48,0x0021);g.wh(IO+0x4a,0x0031);
            for(int i=0;i<128;i++)g.wh(0x07000000+i*8,0x0200);
            g.wh(0x07000000,0x042c);g.wh(0x07000002,0x4060);g.wh(0x07000004,0);
            for(int j=0;j<64;j++)g.wh(0x06010000+j*2,0x0101);
            g.wh(0x07000008,48);g.wh(0x0700000a,100);g.wh(0x0700000c,0x0404);
            for(int i=0;i<16;i++)g.wh(0x06010080+2*i,0x2222);
            g.wh(IO+0x52,0x1000);g.wh(IO+0x54,16);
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
const transitions=[
    [0x0000,0x0100], // semi OBJ can force alpha even with no global blend style
    [0x0100,0x0040], // no second BG target
    [0x0040,0x0140], // no explicit OBJ first target, but semi OBJ blends
    [0x0140,0x1040], // another OBJ cannot be the second pixel
    [0x1040,0x0180], // semi OBJ ignores ordinary brighten style
    [0x0180,0x01c0], // and ordinary darken style
    [0x01c0,0x0090], // without any second target, selected OBJ can brighten
    [0x0090,0x00d0], // same fallback to darken
    [0x00d0,0x01d0], // valid alpha takes precedence over selected OBJ darken
];
function fixtures(){
    const rows=[],expected=[];
    for(let thumb=0;thumb<2;thumb++)for(let blank=0;blank<2;blank++)
    for(let kind=0;kind<2;kind++)for(const [old,next] of transitions){
        const cut=53;
        rows.push([thumb,blank,cut,kind,old,next].join(" "));
        let pixels="";
        for(let y=0;y<160;y++)for(let x=0;x<240;x++){
            const reg=y<cut+blank?old:next;
            const semi=y>=44&&y<60&&x>=96&&x<112&&x%2===0;
            const ordinary=y>=48&&y<56&&x>=100&&x<108;
            const suppress=kind===1&&y>=44&&y<60&&x>=104&&x<106;
            const bg=x&1?0x4108:0x2010;
            const fade=(reg&0x10)!==0&&(reg&0x80)!==0?(reg&0x40)!==0?0:0x7fff:null;
            pixels+=rgb(suppress?bg:semi?(reg&0x100)!==0?bg:(fade??0x5fc4):ordinary?(fade??0x01dc):bg);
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
    const file=path.join(tmp,"ObjSemiProbe.java");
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
        check(run(java,["-Xmx96m","-cp",classes,"com.gba2apk.game.ObjSemiProbe",p.toString(16),matrix]),rows,expected,"detached JVM "+off);
    }
    console.log("APKC_GBA_SEMI_OBJ_BLEND_CPU_SCANLINE_PHASE_OK 144 cases 5529600 exact pixels per runtime");
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
