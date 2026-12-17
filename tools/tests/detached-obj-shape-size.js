"use strict";
// A translated CPU halfword store changes regular OBJ shape or size mid-frame.
// Independent dimension and coordinate model, including partial left clipping.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
    path=require("node:path"),{execFileSync}=require("node:child_process");
const root=path.resolve(__dirname,"../.."),tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-obj-shape-size-")),
    oracle=process.argv[2]&&path.resolve(process.argv[2]),java=process.env.JAVA_HOME?
        path.join(process.env.JAVA_HOME,"bin/java"):"java";
if(!oracle||process.argv.length!==3)throw new Error("usage: node detached-obj-shape-size.js oracle");
const run=(bin,args)=>execFileSync(bin,args,{cwd:root,timeout:80000,encoding:"utf8",maxBuffer:16*1024*1024}).trim();
const src=d=>fs.readdirSync(d).filter(n=>n.endsWith(".java")).map(n=>path.join(d,n));
const probe=`
package com.gba2apk.game;
import java.nio.file.*;
public final class ObjShapeSizeProbe {
    private static final int IO=0x04000000, VRAM=0x06000000;
    public static void main(String[] args) throws Exception {
        if(!Program.NO_CARTRIDGE)throw new AssertionError("not detached");
        int p=Integer.parseUnsignedInt(args[0],16);
        for(String row:Files.readAllLines(Paths.get(args[1]))){
            String[] a=row.split(" ");
            int thumb=Integer.parseInt(a[0]),phase=Integer.parseInt(a[1]),cut=Integer.parseInt(a[2]);
            int oamLane=Integer.parseInt(a[3]),xCoord=Integer.parseInt(a[4]);
            int initialA=Integer.parseInt(a[5]),initialB=Integer.parseInt(a[6]),next=Integer.parseInt(a[7]);
            int addr=0x07000000+oamLane;
            Game g=new Game(new byte[0]);
            if(g.rom.length!=0)throw new AssertionError("cartridge payload");
            g.wh(IO,0x1040);g.wh(0x05000000,0x6208);
            for(int i=1;i<=8;i++)g.wh(0x05000200+2*i,i*0x421);
            for(int i=0;i<128;i++)g.wh(0x07000000+8*i,0x0200);
            g.wh(0x07000000,initialA);g.wh(0x07000002,initialB|xCoord);
            g.wh(0x07000004,0);
            for(int t=0;t<64;t++)for(int y=0;y<8;y++)for(int x=0;x<2;x++)
                g.wh(VRAM+0x10000+t*32+y*4+x*2,(1+((t+2*y)&7))*0x1111);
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
// Rows indexed by legal shape and size; pairs are width and height in pixels.
const dimensions=[[[8,8],[16,16],[32,32],[64,64]],
    [[16,8],[32,8],[32,16],[64,32]],[[8,16],[8,32],[16,32],[32,64]]];
function frame(shape0,size0,shape1,size1,xCoord,firstNew,transpose=false){
    const lines=[];
    for(let y=0;y<160;y++){
        const shape=y<firstNew?shape0:shape1,size=y<firstNew?size0:size1;
        let [width,height]=dimensions[shape][size];
        if(transpose)[width,height]=[height,width];
        const v=y-44,left=xCoord>=256?xCoord-512:xCoord;
        let line="";
        for(let x=0;x<240;x++){
            const u=x-left;
            if(v<0||v>=height||u<0||u>=width){line+=rgb(0x6208);continue;}
            const tile=(v>>3)*(width>>3)+(u>>3);
            line+=rgb((1+((tile+2*(v&7))&7))*0x421);
        }
        lines.push(line);
    }
    return lines.join("");
}
function fixtures(lane){
    const rows=[],expected=[];let mutantCaught=0;
    for(const thumb of [0,1])for(const phase of [0,1])for(const xCoord of [32,507])
    for(const shape of [0,1,2])for(const size of [0,1,2,3]){
        const newShape=lane===0?(shape+1)%3:shape,newSize=lane===2?(size+1)%4:size,cut=49;
        const a=44|(shape<<14),b=size<<14;
        const next=lane===0?44|(newShape<<14):xCoord|(newSize<<14);
        const args=[thumb,phase,cut,lane,xCoord,a,b,next];
        const good=frame(shape,size,newShape,newSize,xCoord,cut+phase);
        rows.push(args.join(" "));expected.push(good);
        if(good!==frame(shape,size,newShape,newSize,xCoord,cut+phase,true))mutantCaught++;
    }
    assert.ok(mutantCaught>=64,"a transposed dimension table must not survive");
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
    const file=path.join(tmp,"ObjShapeSizeProbe.java");
    fs.writeFileSync(file,probe);
    const suites=[0,2].map(lane=>{
        const {rows,expected}=fixtures(lane);
        const matrix=path.join(tmp,"rows-"+lane);
        fs.writeFileSync(matrix,rows.join("\n")+"\n");
        return {rows,expected,matrix,lane};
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
        for(const {rows,expected,matrix,lane} of suites)
            check(run(oracle,[cart,p.toString(16),matrix]),rows,expected,"stock mGBA "+off+"/"+lane);
        run(process.execPath,["tools/recompiler.js",cart,"64","--profile",profile,"--java-dir",gen,"--no-cartridge","--audit",path.join(tmp,"audit"+off+".json")]);
        fs.unlinkSync(cart);fs.mkdirSync(classes);
        run(java,["-Xmx300m","-XX:ActiveProcessorCount=2","-m","jdk.compiler/com.sun.tools.javac.Main","-source","8","-target","8",
            "-d",classes,...src(gen),...src(path.join(root,"java/src/com/gba2apk/game")),file]);
        for(const {rows,expected,matrix,lane} of suites)
            check(run(java,["-Xmx96m","-cp",classes,"com.gba2apk.game.ObjShapeSizeProbe",p.toString(16),matrix]),rows,expected,"detached JVM "+off+"/"+lane);
    }
    console.log("APKC_GBA_OBJ_SHAPE_SIZE_OK 384 cases 14745600 exact pixels per runtime");
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
