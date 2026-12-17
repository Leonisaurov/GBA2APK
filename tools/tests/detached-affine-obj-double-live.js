"use strict";
// Live affine OBJ bounds: toggling attr0 bit 9 changes the destination canvas, not the source texture.
// Compare signed inverse transforms using a source-space model independent of the raster implementation.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
    path=require("node:path"),{execFileSync}=require("node:child_process");
const root=path.resolve(__dirname,"../.."),tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-affine-obj-clip-phase-")),
    oracle=process.argv[2]&&path.resolve(process.argv[2]),java=process.env.JAVA_HOME?
        path.join(process.env.JAVA_HOME,"bin/java"):"java";
if(!oracle||process.argv.length!==3)throw new Error("usage: node detached-affine-obj-double-live.js oracle");
const run=(bin,args)=>execFileSync(bin,args,{cwd:root,timeout:80000,encoding:"utf8",maxBuffer:8*1024*1024}).trim();
const src=d=>fs.readdirSync(d).filter(n=>n.endsWith(".java")).map(n=>path.join(d,n));
const probe=`
package com.gba2apk.game;
import java.nio.file.*;
public final class AffineObjDoubleLive {
    private static final int IO=0x04000000, VRAM=0x06000000;
    public static void main(String[] args) throws Exception {
        if(!Program.NO_CARTRIDGE)throw new AssertionError("not detached");
        int p=Integer.parseUnsignedInt(args[0],16);
        for(String row:Files.readAllLines(Paths.get(args[1]))){
            String[] a=row.split(" ");
            int thumb=Integer.parseInt(a[0]),phase=Integer.parseInt(a[1]),cut=Integer.parseInt(a[2]);
            int kind=Integer.parseInt(a[3]),addr=0x07000000,old=Integer.parseInt(a[4]),next=Integer.parseInt(a[5]);
            Game g=new Game(new byte[0]);
            if(g.rom.length!=0)throw new AssertionError("cartridge payload");
            int deep=kind&1,one=kind&2,variant=kind>>>2;
            int[][] matrix={{0,256,-256,0},{128,96,-64,192},{-256,0,0,128}},
                pos={{-5,-4},{87,41},{220,140}};
            g.wh(0x05000000,0x6208);
            for(int i=1;i<=13;i++)g.wh(0x05000200+i*2,i*0x421);
            for(int i=0;i<128;i++)g.wh(0x07000000+i*8,0x0200);
            g.wh(0x07000000,old);
            g.wh(0x07000002,(pos[variant][0]&511)|0x4800);g.wh(0x07000004,16);
            for(int i=0;i<4;i++)g.wh(0x07000086+8*i,matrix[variant][i]);
            for(int y=0;y<16;y++)for(int x=0;x<16;x+=deep!=0?2:4){
                int block=16+(x/8)*(1+deep)+(y/8)*(one!=0?2*(1+deep):32);
                int shift=deep!=0?8:4,count=16/shift,packed=0;
                for(int j=0;j<count;j++)packed|=(1+((x+j)*3+y*5)%13)<<(j*shift);
                g.wh(VRAM+0x10000+block*32+(y%8)*(deep!=0?8:4)+x%8/(deep!=0?1:2),packed);
            }
            g.wh(IO,0x1000|(one!=0?64:0));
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
const geometry=[
    {pos:[-5,-4],m:[0,1,-1,0]}, // quarter rotation, clipped left/top
    {pos:[87,41],m:[1/2,3/8,-1/4,3/4]}, // mixed scale and shear
    {pos:[220,140],m:[-1,0,0,1/2]}, // reflection and scaling, clipped right/bottom
];
function fixtures(reverse){
    const rows=[],expected=[];let detected=0;
    for(const thumb of [0,1])for(const blank of [0,1])for(let kind=0;kind<12;kind++){
        const {pos:[ox,oy],m:[a,b,c,d]}=geometry[kind>>2],cut=oy+11;
        const base=(oy&255)|0x0100|((kind&1)<<13);
        const old=base|(reverse?0x0200:0),next=old^0x0200;
        rows.push([thumb,blank,cut,kind,old,next].join(" "));
        let pixels="",wrong="";
        for(let y=0;y<160;y++)for(let x=0;x<240;x++){
            const now=y>=cut+blank,wide=!!((now?next:old)&0x0200),side=wide?32:16;
            const dx=x-ox,dy=y-oy;
            const sample=center=>{
                const u=Math.floor(a*(dx-center)+b*(dy-center))+8;
                const v=Math.floor(c*(dx-center)+d*(dy-center))+8;
                return rgb(dx<0||dx>=side||dy<0||dy>=side||u<0||u>=16||v<0||v>=16
                    ?0x6208:(1+(u*3+v*5)%13)*0x421);
            };
            pixels+=sample(side/2);
            wrong+=sample(8); // bad implementations treat bit 9 as merely a clip extents bit
        }
        if(pixels!==wrong)detected++;
        expected.push(pixels);
    }
    assert.equal(detected,rows.length,"fixed point mutation must change every full-frame result");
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
    const file=path.join(tmp,"AffineObjDoubleLive.java");
    fs.writeFileSync(file,probe);
    const suites=[false,true].map(reverse=>{
        const {rows,expected}=fixtures(reverse);
        const matrix=path.join(tmp,"rows-"+reverse);
        fs.writeFileSync(matrix,rows.join("\n")+"\n");
        return {rows,expected,matrix,reverse};
    });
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
        for(const {rows,expected,matrix,reverse} of suites)
            check(run(oracle,[cart,p.toString(16),matrix]),rows,expected,"stock mGBA "+off+"/"+reverse);
        run(process.execPath,["tools/recompiler.js",cart,"64","--profile",profile,"--java-dir",gen,"--no-cartridge","--audit",path.join(tmp,"audit"+off+".json")]);
        fs.unlinkSync(cart);fs.mkdirSync(classes);
        run(java,["-Xmx300m","-XX:ActiveProcessorCount=2","-m","jdk.compiler/com.sun.tools.javac.Main","-source","8","-target","8",
            "-d",classes,...src(gen),...src(path.join(root,"java/src/com/gba2apk/game")),file]);
        for(const {rows,expected,matrix,reverse} of suites)
            check(run(java,["-Xmx96m","-cp",classes,"com.gba2apk.game.AffineObjDoubleLive",p.toString(16),matrix]),rows,expected,"detached JVM "+off+"/"+reverse);
    }
    console.log("APKC_GBA_AFFINE_OBJ_DOUBLE_LIVE_OK 192 cases 7372800 exact pixels per runtime");
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
