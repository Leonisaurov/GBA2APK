"use strict";
// Independent RGB555 live affine OBJ coefficient ownership oracle. A live CPU store before the drawing
// cutoff affects this row; a store in HBlank first affects its successor.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
    path=require("node:path"),{execFileSync}=require("node:child_process");
const root=path.resolve(__dirname,"../.."),tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-affine-obj-matrix-phase-")),
    oracle=process.argv[2]&&path.resolve(process.argv[2]),java=process.env.JAVA_HOME?
        path.join(process.env.JAVA_HOME,"bin/java"):"java";
if(!oracle||process.argv.length!==3)throw new Error("usage: node detached-affine-obj-matrix-cpu-phase.js oracle");
const run=(bin,args)=>execFileSync(bin,args,{cwd:root,timeout:80000,encoding:"utf8",maxBuffer:8*1024*1024}).trim();
const src=d=>fs.readdirSync(d).filter(n=>n.endsWith(".java")).map(n=>path.join(d,n));
const probe=`
package com.gba2apk.game;
import java.nio.file.*;
public final class AffineObjMatrixProbe {
    private static final int IO=0x04000000, VRAM=0x06000000;
    public static void main(String[] args) throws Exception {
        if(!Program.NO_CARTRIDGE)throw new AssertionError("not detached");
        int p=Integer.parseUnsignedInt(args[0],16);
        for(String row:Files.readAllLines(Paths.get(args[1]))){
            String[] a=row.split(" ");
            int thumb=Integer.parseInt(a[0]),phase=Integer.parseInt(a[1]),cut=Integer.parseInt(a[2]);
            int kind=Integer.parseInt(a[3]),addr=0x07000086+8*Integer.parseInt(a[4]),next=Integer.parseInt(a[5]);
            Game g=new Game(new byte[0]);
            if(g.rom.length!=0)throw new AssertionError("cartridge payload");
            int deep=kind&1,one=kind&2,variant=kind>>>2;
            int[][] matrix={{0,256,-256,0},{128,96,-64,192},{-256,0,0,128}},
                pos={{-5,-8},{87,41},{220,140}};
            g.wh(0x05000000,0x6208);
            for(int i=1;i<=13;i++)g.wh(0x05000200+i*2,i*0x421);
            for(int i=0;i<128;i++)g.wh(0x07000000+i*8,0x0200);
            g.wh(0x07000000,(pos[variant][1]&255)|0x0300|(deep<<13));
            g.wh(0x07000002,(pos[variant][0]&511)|0x4800);g.wh(0x07000004,16);
            g.wh(0x07000008,(pos[variant][1]&255)|0x0300|(deep<<13));
            g.wh(0x0700000a,150|0x4a00);g.wh(0x0700000c,16);
            for(int i=0;i<4;i++){
                g.wh(0x07000086+8*i,matrix[variant][i]);
                g.wh(0x070000a6+8*i,matrix[variant][i]);
            }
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
    {pos:[-5,-8],m:[0,1,-1,0]}, // quarter rotation, clipped left/top
    {pos:[87,41],m:[1/2,3/8,-1/4,3/4]}, // mixed scale and shear
    {pos:[220,140],m:[-1,0,0,1/2]}, // reflection and scaling, clipped right/bottom
];
function fixtures(){
    const rows=[],expected=[];
    for(let thumb=0;thumb<2;thumb++)for(let blank=0;blank<2;blank++)
    for(const [kind,coefficient] of [[0,0],[3,1],[4,2],[7,3],[8,0],[11,1],[2,2],[9,3]]){
        const {pos:[ox,oy],m}=geometry[kind>>2],cut=oy+16;
        const replacement=[-128,-160,160,-128][coefficient];
        assert.notEqual(m[coefficient],replacement/256);
        const adjusted=m.slice();
        adjusted[coefficient]=replacement/256;
        rows.push([thumb,blank,cut,kind,coefficient,replacement&65535].join(" "));
        function sample(x,y,sx,[a,b,c,d]){
            const vx=x-sx,vy=y-oy;
            if(vx<0||vx>=32||vy<0||vy>=32)return 0;
            const u=Math.floor(a*(vx-16)+b*(vy-16))+8;
            const v=Math.floor(c*(vx-16)+d*(vy-16))+8;
            return u<0||u>=16||v<0||v>=16?0:1+(u*3+v*5)%13;
        }
        let pixels="", changed=0, guard=0;
        for(let y=0;y<160;y++)for(let x=0;x<240;x++){
            const lit=sample(x,y,ox,y>=cut+blank?adjusted:m);
            const neighbor=sample(x,y,150,m);
            assert.ok(!lit||!neighbor,"disjoint affine OBJ fixtures");
            changed+=(y>=cut+blank&&lit!==sample(x,y,ox,m))?1:0;
            guard+=(y>=cut+blank&&neighbor!==sample(x,y,150,adjusted))?1:0;
            const seen=lit||neighbor;
            pixels+=rgb(seen?seen*0x421:0x6208);
        }
        assert.ok(changed!==0&&guard!==0,"active coefficient and isolated neighbor must be observable");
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
    const file=path.join(tmp,"AffineObjMatrixProbe.java");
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
        check(run(java,["-Xmx96m","-cp",classes,"com.gba2apk.game.AffineObjMatrixProbe",p.toString(16),matrix]),rows,expected,"detached JVM "+off);
    }
    console.log("APKC_GBA_AFFINE_OBJ_MATRIX_CPU_SCANLINE_PHASE_OK 64 cases 2457600 exact pixels per runtime");
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
