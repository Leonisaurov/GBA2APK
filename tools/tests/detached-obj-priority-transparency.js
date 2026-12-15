"use strict";
// Independent RGB555 overlapping OBJ priority and transparency oracle. A live CPU store before the drawing
// cutoff affects this row; a store in HBlank first affects its successor.
// The fixtures keep OBJ geometry fixed and use opaque BG0 and pairs of 4bpp OBJs.
// The pairs cover same-rank OAM order, both rank orders, and a wide rank gap.
// Alternating transparent and solid texels (in each OAM order) distinguish
// the inherited priority of an already visible color from its palette source.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
    path=require("node:path"),{execFileSync}=require("node:child_process");
const root=path.resolve(__dirname,"../.."),tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-obj-priority-transparency-")),
    oracle=process.argv[2]&&path.resolve(process.argv[2]),java=process.env.JAVA_HOME?
        path.join(process.env.JAVA_HOME,"bin/java"):"java";
if(!oracle||process.argv.length!==3)throw new Error("usage: node detached-obj-priority-transparency.js oracle");
const run=(bin,args)=>execFileSync(bin,args,{cwd:root,timeout:80000,encoding:"utf8",maxBuffer:8*1024*1024}).trim();
const src=d=>fs.readdirSync(d).filter(n=>n.endsWith(".java")).map(n=>path.join(d,n));
const probe=`
package com.gba2apk.game;
import java.nio.file.*;
public final class ObjPriorityTransparencyProbe {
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
            g.wh(0x05000000,0x6208);g.wh(0x05000002,0x001f);
            g.wh(0x05000202,0x03e0);g.wh(0x05000204,0x7c00);
            for(int i=0;i<128;i++)g.wh(0x07000000+i*8,0x0200);
            for(int u=0;u<16;u++){
                g.wh(VRAM+u*2,0x1111);g.wh(VRAM+0x10000+u*2,0x1111);
                g.wh(VRAM+0x10020+u*2,kind==0?0x2222:0x2020);
            }
            final int[][] pairs={{2,2},{2,1},{1,2},{3,0}};
            for(int i=0;i<pairs.length;i++){
                int x=24+i*40,addr=0x07000000+i*16;
                for(int j=0;j<2;j++){
                    int at=addr+j*8, tile=kind==2?1-j:j;
                    g.wh(at,42);g.wh(at+2,x);g.wh(at+4,(pairs[i][j]<<10)|tile);
                }
            }
            g.wh(IO,0x1140);g.wh(IO+8,0x0800|old);
            g.stepFrame(20000);
            final boolean[] written={false};
            g.blockObserver=key->{
                if(written[0]||g.rh(IO+6)!=cut||((g.rh(IO+4)>>>1)&1)!=phase)return;
                written[0]=true;
                int saved=g.R[15],state=g.CPSR,site=p+8*thumb;
                g.CPSR=0xa00000df|(thumb==1?32:0);g.R[15]=site;
                g.R[0]=IO+8;g.R[1]=0x0800|next;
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
    const rows=[],expected=[];
    for(let thumb=0;thumb<2;thumb++)for(let blank=0;blank<2;blank++)
    for(let kind=0;kind<3;kind++)for(const [old,next] of [[0,2],[1,3],[3,1],[2,0]]){
        const cut=45;
        rows.push([thumb,blank,cut,kind,old,next].join(" "));
        let pixels="";
        const pairs=[[2,2],[2,1],[1,2],[3,0]];
        for(let y=0;y<160;y++)for(let x=0;x<240;x++){
            const bp=y<cut+blank?old:next;
            let priority=4, color=0x001f;
            if(y>=42&&y<50)for(let i=0;i<pairs.length;i++){
                const u=x-24-i*40;
                if(u<0||u>=8)continue;
                for(let j=0;j<2;j++){
                    const p=pairs[i][j],tile=kind===2?1-j:j;
                    if(p>=priority)continue;
                    const opaque=tile===0||kind===0||!!(u&1);
                    if(opaque)color=tile===0?0x03e0:0x7c00;
                    // A transparent sample can retag an already selected OBJ
                    // but cannot establish a visible OBJ before one exists.
                    if(opaque||priority<4)priority=p;
                }
            }
            pixels+=rgb(priority<=bp?color:0x001f);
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
    const file=path.join(tmp,"ObjPriorityTransparencyProbe.java");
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
        const audit=fs.readFileSync(path.join(tmp,"audit"+off+".json"),"utf8");
        const report=JSON.parse(audit);
        assert.equal(report.coverage.missingRoutes.routes,0);
        fs.unlinkSync(cart);fs.mkdirSync(classes);
        run(java,["-Xmx300m","-XX:ActiveProcessorCount=2","-m","jdk.compiler/com.sun.tools.javac.Main","-source","8","-target","8",
            "-d",classes,...src(gen),...src(path.join(root,"java/src/com/gba2apk/game")),file]);
        check(run(java,["-Xmx96m","-cp",classes,"com.gba2apk.game.ObjPriorityTransparencyProbe",p.toString(16),matrix]),rows,expected,"detached JVM "+off);
    }
    console.log("APKC_GBA_OBJ_PRIORITY_TRANSPARENCY_CPU_SCANLINE_PHASE_OK 96 cases 3686400 exact pixels per runtime");
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
