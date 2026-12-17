"use strict";
// A regular OBJ X coordinate wraps in its 9-bit field, not at the screen edge.
// A CPU ATTR1 write in HBlank first changes the next line; tile origin follows
// the clipped object (rather than restarting its pattern at the screen edge).
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
    path=require("node:path"),{execFileSync}=require("node:child_process");
const root=path.resolve(__dirname,"../.."),tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-obj-x-wrap-")),
    oracle=process.argv[2]&&path.resolve(process.argv[2]),java=process.env.JAVA_HOME?
        path.join(process.env.JAVA_HOME,"bin/java"):"java";
if(!oracle||process.argv.length!==3)throw new Error("usage: node detached-obj-x-wrap-cpu-phase.js oracle");
const run=(bin,args)=>execFileSync(bin,args,{cwd:root,timeout:80000,encoding:"utf8",maxBuffer:12*1024*1024}).trim();
const src=d=>fs.readdirSync(d).filter(n=>n.endsWith(".java")).map(n=>path.join(d,n));
const probe=`
package com.gba2apk.game;
import java.nio.file.*;
public final class ObjXWrapProbe {
    private static final int IO=0x04000000, VRAM=0x06000000;
    public static void main(String[] args) throws Exception {
        if(!Program.NO_CARTRIDGE)throw new AssertionError("not detached");
        int p=Integer.parseUnsignedInt(args[0],16);
        for(String row:Files.readAllLines(Paths.get(args[1]))){
            String[] a=row.split(" ");
            int thumb=Integer.parseInt(a[0]),phase=Integer.parseInt(a[1]),cut=Integer.parseInt(a[2]);
            int kind=Integer.parseInt(a[3]),old=Integer.parseInt(a[4]),next=Integer.parseInt(a[5]);
            int addr=0x07000002,deep=kind&1,mode=kind&4,base=mode==0?0:512;
            Game g=new Game(new byte[0]);
            if(g.rom.length!=0)throw new AssertionError("cartridge payload");
            g.wh(IO,0x1060|mode);g.wh(0x05000000,0x6208);
            for(int color=1;color<=15;color++)g.wh(0x05000200+2*color,0x0421*color);
            for(int i=0;i<128;i++)g.wh(0x07000000+i*8,0x0200);
            g.wh(0x07000000,40|0x4000|(deep<<13));g.wh(0x07000004,base);
            g.wh(0x07000008,40|0x4000|(deep<<13));g.wh(0x0700000a,104);
            g.wh(0x0700000c,base);
            int rowBytes=deep==1?8:4,tileBytes=rowBytes*8;
            for(int tile=0;tile<2;tile++)for(int y=0;y<8;y++)for(int b=0;b<rowBytes;b+=2){
                int x=8*tile+(deep==1?b:2*b),value=0;
                for(int k=0;k<(deep==1?2:4);k++)value|=((3*(x+k)+5*y)%16)<<(k*(deep==1?8:4));
                g.wh(VRAM+0x10000+base*32+tile*tileBytes+y*rowBytes+b,value);
            }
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
function fixtures(wrap=true){
    const rows=[],expected=[];
    for(const thumb of [0,1])for(const deep of [0,1])for(const mode of [0,4])
    for(const endpoints of [[507,236],[511,0],[496,240]])for(const forward of [false,true])for(const cut of [42,45]){
        const [first,then]=forward?endpoints:[...endpoints].reverse();
        rows.push([thumb,1,cut,mode|deep,first,then].join(" "));
        let pixels="";
        for(let y=0;y<160;y++)for(let x=0;x<240;x++){
            const bits=y<=cut?first:then;
            const left=wrap&&bits>=256?bits-512:bits;
            const a=x>=left&&x<left+16,b=x>=104&&x<120;
            if(y<40||y>=48||(!a&&!b)){pixels+=rgb(0x6208);continue;}
            const tx=x-(a?left:104),ty=y-40;
            const index=(3*tx+5*ty)%16;
            pixels+=rgb(index?0x0421*index:0x6208);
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
    const file=path.join(tmp,"ObjXWrapProbe.java");
    fs.writeFileSync(file,probe);
    const {rows,expected}=fixtures();
    // Omitting X wrapping must be detectable, but a fully clipped object
    // stays invisible in both models.
    const unsigned=fixtures(false).expected;
    assert.equal(expected.filter((frame,i)=>frame!==unsigned[i]).length,64);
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
        check(run(java,["-Xmx96m","-cp",classes,"com.gba2apk.game.ObjXWrapProbe",p.toString(16),matrix]),rows,expected,"detached JVM "+off);
    }
    console.log("APKC_GBA_OBJ_X_WRAP_CPU_PHASE_OK 192 cases 7372800 exact pixels per runtime");
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
