"use strict";
// In mode 2, affine tile index zero selects the lower affine plane or backdrop.
// Even components avoid RGB expansion rounding and isolate target selection.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
    path=require("node:path"),{execFileSync}=require("node:child_process");
const root=path.resolve(__dirname,"../.."),tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-affine-index-zero-alpha-")),
    oracle=process.argv[2]&&path.resolve(process.argv[2]),java=process.env.JAVA_HOME?
        path.join(process.env.JAVA_HOME,"bin/java"):"java";
if(!oracle||process.argv.length!==3)throw new Error("usage: node detached-affine-index-zero-alpha.js oracle");
const run=(bin,args)=>execFileSync(bin,args,{cwd:root,timeout:80000,encoding:"utf8",maxBuffer:12*1024*1024}).trim();
const src=d=>fs.readdirSync(d).filter(n=>n.endsWith(".java")).map(n=>path.join(d,n));
const probe=`
package com.gba2apk.game;
import java.nio.file.*;
public final class AffineIndexZeroAlphaProbe {
    private static final int IO=0x04000000, VRAM=0x06000000;
    public static void main(String[] args) throws Exception {
        if(!Program.NO_CARTRIDGE)throw new AssertionError("not detached");
        int p=Integer.parseUnsignedInt(args[0],16);
        for(String row:Files.readAllLines(Paths.get(args[1]))){
            String[] a=row.split(" ");
            int thumb=Integer.parseInt(a[0]),phase=Integer.parseInt(a[1]),cut=Integer.parseInt(a[2]);
            int pattern=Integer.parseInt(a[3]),old=Integer.parseInt(a[4]),next=Integer.parseInt(a[5]);
            int addr=IO+0x50;
            Game g=new Game(new byte[0]);
            if(g.rom.length!=0)throw new AssertionError("cartridge payload");
            g.wh(IO,0x1c62);g.wh(IO+0x0c,0x3001);g.wh(IO+0x0e,0x3106);
            g.wh(IO+0x20,256);g.wh(IO+0x26,256);g.wh(IO+0x30,256);g.wh(IO+0x36,256);
            g.wh(0x05000000,0x6208);g.wh(0x05000002,0x0382);
            g.wh(0x05000004,pattern==0?0x7a10:0x0382);g.wh(0x05000202,0x50d8);
            g.wh(IO+0x52,0x0808);
            for(int y=0;y<8;y++)for(int x=0;x<8;x+=2){
                g.wh(VRAM+y*8+x,pattern==0?0x0100:0x0001);
                g.wh(VRAM+0x4000+y*8+x,(y&1)==0?0x0202:0);
            }
            for(int i=0;i<0x800;i+=2)g.wh(VRAM+0x8000+i,0);
            for(int i=0;i<128;i++)g.wh(0x07000000+i*8,0x0200);
            g.wh(0x07000000,0x400|40);g.wh(0x07000002,0);g.wh(0x07000004,0);
            g.wh(0x07000008,0x400|40);g.wh(0x0700000a,236);g.wh(0x0700000c,0);
            for(int i=0;i<16;i++)g.wh(VRAM+0x10000+i*2,0x1111);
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
const mix=(a,b)=>[0,5,10].reduce((out,k)=>out|((((a>>>k)&31)+((b>>>k)&31))>>1)<<k,0);
function fixtures(forceOpaque=false, discardPlane=false){
    const rows=[],expected=[];
    for(const thumb of [0,1])for(const pattern of [0,1])for(const targets of [[4,8],[4,32],[8,32]])
    for(const reverse of [false,true])for(const cut of [41,45]){
        const [first,then]=reverse?[...targets].reverse():targets;
        rows.push([thumb,1,cut,pattern,first<<8,then<<8].join(" "));
        let pixels="";
        for(let y=0;y<160;y++)for(let x=0;x<240;x++){
            const top=(x&1)!==pattern, lower=(y&1)===0;
            const selected=top||forceOpaque||(discardPlane&&lower&&pattern===1)?4:lower?8:32;
            const under=top?0x0382:forceOpaque?0x6208:lower?(pattern===0?0x7a10:0x0382):0x6208;
            const sprite=y>=40&&y<48&&(x<8||x>=236);
            const second=y<=cut?first:then;
            pixels+=rgb(!sprite?under:selected===second?mix(0x50d8,under):0x50d8);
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
    const file=path.join(tmp,"AffineIndexZeroAlphaProbe.java");
    fs.writeFileSync(file,probe);
    const {rows,expected}=fixtures();
    const mutant=fixtures(true).expected;
    assert.equal(mutant.filter((x,i)=>x!==expected[i]).length,rows.length);
    // With identical visible BG2/BG3 RGB, replacing provenance alone must still
    // lose the alpha selections in every equal-color case.
    const byColor=fixtures(false,true).expected;
    assert.equal(byColor.filter((x,i)=>x!==expected[i]).length,24);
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
        check(run(java,["-Xmx96m","-cp",classes,"com.gba2apk.game.AffineIndexZeroAlphaProbe",p.toString(16),matrix]),rows,expected,"detached JVM "+off);
    }
    console.log("APKC_GBA_AFFINE_INDEX_ZERO_ALPHA_OK 96 cases 3686400 exact pixels per runtime");
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
