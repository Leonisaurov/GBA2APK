"use strict";
// Whole-sprite OAM-order budget witness, not a model of partial hardware sprites.
// A halfword DISPCNT write during HBlank changes the next line budget.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
    path=require("node:path"),{execFileSync}=require("node:child_process");
const root=path.resolve(__dirname,"../.."),tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-obj-scanline-budget-")),
    oracle=process.argv[2]&&path.resolve(process.argv[2]),java=process.env.JAVA_HOME?
        path.join(process.env.JAVA_HOME,"bin/java"):"java";
if(!oracle||process.argv.length!==3)throw new Error("usage: node detached-obj-scanline-budget.js oracle");
const run=(bin,args)=>execFileSync(bin,args,{cwd:root,timeout:80000,encoding:"utf8",maxBuffer:8*1024*1024}).trim();
const src=d=>fs.readdirSync(d).filter(n=>n.endsWith(".java")).map(n=>path.join(d,n));
const probe=`
package com.gba2apk.game;
import java.nio.file.*;
public final class ObjScanlineBudget {
    private static final int IO=0x04000000, VRAM=0x06000000;
    public static void main(String[] args) throws Exception {
        if(!Program.NO_CARTRIDGE)throw new AssertionError("not detached");
        int p=Integer.parseUnsignedInt(args[0],16);
        for(String row:Files.readAllLines(Paths.get(args[1]))){
            String[] a=row.split(" ");
            int thumb=Integer.parseInt(a[0]),phase=Integer.parseInt(a[1]),cut=Integer.parseInt(a[2]);
            int width=Integer.parseInt(a[3]),count=Integer.parseInt(a[4]),
                old=Integer.parseInt(a[5]),next=Integer.parseInt(a[6]),partial=Integer.parseInt(a[7]),affine=Integer.parseInt(a[8]),ghostX=Integer.parseInt(a[9]),ghostY=Integer.parseInt(a[10]),addr=IO;
            boolean compare=args.length>=3,unsupported=args.length==4;
            Game g=compare?Game.stockObjBudgetProbe():new Game(new byte[0]);
            if(g.rom.length!=0)throw new AssertionError("cartridge payload");
            g.wh(IO,old);g.wh(0x05000000,0x6208);g.wh(0x05000202,0x2010);g.wh(0x05000204,0x4108);
            for(int i=0;i<128;i++)g.wh(0x07000000+i*8,0x0200);
            int attr=(affine==1?0x100:affine==2?0x300:0)|(unsupported?0x1000:0);
            if(affine!=0){
                g.wh(0x07000006,0x0100);g.wh(0x0700000e,0);
                g.wh(0x07000016,0);g.wh(0x0700001e,0x0100);
            }
            for(int i=0;i<count;i++){
                g.wh(0x07000000+i*8,ghostY|attr);
                g.wh(0x07000002+i*8,(width==64?0xc000:0x8000)|ghostX);
                g.wh(0x07000004+i*8,0);
            }
            int end=0x07000000+count*8;
            int size=partial!=0?(width==64?0xc000:0x8000):0;
            g.wh(end,ghostY==40?40:0);g.wh(end+2,size|88);g.wh(end+4,128);
            for(int i=0;i<(partial!=0?(width/8)*16:16);i++)g.wh(VRAM+0x11000+i*2,0x1111);
            if(partial!=0){
                g.wh(end+8,40);g.wh(end+10,176);g.wh(end+12,224);
                for(int i=0;i<16;i++)g.wh(VRAM+0x11c00+i*2,0x2222);
            }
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
const partial=process.env.GBA_OBJ_BUDGET_PARTIAL==="1",affineRun=process.env.GBA_OBJ_BUDGET_AFFINE==="1",
    xRun=process.env.GBA_OBJ_BUDGET_X==="1",yRun=process.env.GBA_OBJ_BUDGET_Y==="1";
assert(Number(partial)+Number(affineRun)+Number(xRun)+Number(yRun)<=1,"run matrices separately");
function fixtures(){
    const rows=[],stock=[],unbounded=[],clip=[];
    for(const thumb of [0,1])for(const width of (affineRun?[32]:[32,64]))
    for(const affine of (affineRun?[1,2]:[0])){
      const cost=affine?10+2*width*affine:width;
      for(const ghostX of (xRun?[240,511-width,512-width,513-width]:[8]))
      for(const ghostY of (yRun?[255-width,256-width,257-width,260-width]:[40]))
      for(const count of (xRun||yRun?[Math.ceil(954/cost),Math.ceil(1210/cost)] :
        partial?[Math.floor(954/cost),Math.floor(1210/cost)]:
        [Math.floor(954/cost),Math.ceil(954/cost),Math.floor(1210/cost),Math.ceil(1210/cost)]))
      for(const shorter of [false,true])for(const cut of (yRun?[0]:xRun?[42]:[42,44])){
        const long=0x1040,short=0x1060;
        rows.push([thumb,1,cut,width,count,shorter?long:short,shorter?short:long,Number(partial),affine,ghostX,ghostY].join(" "));
        let expected="",current="",hypothetical="";
        for(let y=0;y<160;y++)for(let x=0;x<240;x++){
            const limit=(y>cut)===shorter?954:1210,
                // The stock screen-culling model treats equality at 512
                // differently from the immediately preceding invisible box.
                activeY=!yRun||((y-ghostY)&255)<width,
                remaining=limit-(!activeY||ghostX>=240&&ghostX+width<512?0:count*cost),
                sentinelWidth=partial?width:8,top=yRun?0:40;
            const sentinel=y>=top&&y<top+8&&x>=88&&x<88+sentinelWidth;
            const late=partial&&y>=40&&y<48&&x>=176&&x<184;
            current+=rgb(sentinel?0x2010:late?0x4108:0x6208);
            expected+=rgb(sentinel&&remaining>0?0x2010:late&&remaining>sentinelWidth?0x4108:0x6208);
            // Contrast model only: not asserted to be physical hardware.
            hypothetical+=rgb(sentinel&&x-88<remaining?0x2010:late&&remaining>sentinelWidth?0x4108:0x6208);
        }
        stock.push(expected);unbounded.push(current);clip.push(hypothetical);
      }
    }
    return {rows,stock,unbounded,clip};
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
    const file=path.join(tmp,"ObjScanlineBudget.java");
    fs.writeFileSync(file,probe);
    const {rows,stock,unbounded,clip}=fixtures();
    assert.equal(stock.filter((image,i)=>image!==unbounded[i]).length,yRun?28:partial||xRun?32:48);
    if(partial)assert.equal(stock.filter((image,i)=>image!==clip[i]).length,32);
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
        const args=["-Xmx96m","-cp",classes,"com.gba2apk.game.ObjScanlineBudget",p.toString(16),matrix];
        check(run(java,args),rows,unbounded,"ordinary detached JVM (unchanged) "+off);
        check(run(java,[...args,"stock"]),rows,stock,"stock-compatibility detached JVM "+off);
        if(!partial&&!affineRun&&!xRun&&!yRun)
            check(run(java,[...args,"stock","mosaic"]),rows,unbounded,"unsupported mosaic participant falls back "+off);
    }
    console.log(yRun?"APKC_GBA_OBJ_Y_BUDGET_DIAGNOSTIC 128 cases, 56 expected divergences; wrap rows only charged":
        xRun?"APKC_GBA_OBJ_X_BUDGET_DIAGNOSTIC 128 cases, 64 expected divergences; exact wrap edge is charged by stock":
        affineRun?"APKC_GBA_AFFINE_OBJ_SCANLINE_BUDGET_DIAGNOSTIC 128 cases, 96 expected divergent frames":
        partial?"APKC_GBA_OBJ_PARTIAL_BUDGET_DIAGNOSTIC 64 cases, stock draws crossing OBJ whole and drops following OBJ":
        "APKC_GBA_OBJ_SCANLINE_BUDGET_DIAGNOSTIC 128 cases, 96 expected divergent frames");
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
