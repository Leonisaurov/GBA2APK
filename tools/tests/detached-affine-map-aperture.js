"use strict";
// Affine screen-map byte selection across the BG/OBJ VRAM boundary.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
    path=require("node:path"),{execFileSync}=require("node:child_process");
const root=path.resolve(__dirname,"../.."),tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-affine-map-aperture-")),
    oracle=process.argv[2]&&path.resolve(process.argv[2]),java=process.env.JAVA_HOME?
        path.join(process.env.JAVA_HOME,"bin/java"):"java";
if(!oracle||process.argv.length!==3)throw new Error("usage: node detached-affine-map-aperture.js oracle");
const run=(bin,args)=>execFileSync(bin,args,{cwd:root,timeout:80000,encoding:"utf8",maxBuffer:32*1024*1024}).trim();
const src=d=>fs.readdirSync(d).filter(n=>n.endsWith(".java")).map(n=>path.join(d,n));
const probe=`
package com.gba2apk.game;
import java.nio.file.*;
public final class AffineMapApertureProbe {
    private static final int IO=0x04000000, VRAM=0x06000000;
    public static void main(String[] args) throws Exception {
        if(!Program.NO_CARTRIDGE)throw new AssertionError("not detached");
        int p=Integer.parseUnsignedInt(args[0],16);
        for(String row:Files.readAllLines(Paths.get(args[1]))){
            String[] a=row.split(" ");
            int thumb=Integer.parseInt(a[0]),phase=Integer.parseInt(a[1]),cut=Integer.parseInt(a[2]);
            int mode=Integer.parseInt(a[3]),bg=Integer.parseInt(a[4]),size=Integer.parseInt(a[5]),
                bank=Integer.parseInt(a[6]),selected=Integer.parseInt(a[7]);
            int ref=IO+0x20+(bg-2)*0x10;
            int addr=IO+8+2*(selected==1?bg:5-bg),next=(size<<14)|(bank<<8)|4;
            int startY=(0x10000-(bank<<11))*8/(16<<size)-64;
            Game g=new Game(new byte[0]);
            if(g.rom.length!=0)throw new AssertionError("cartridge payload");
            g.wh(IO+8+2*bg,(size<<14)|0x1004);
            g.wh(ref,0x100);g.wh(ref+6,0x100);g.ww(ref+12,startY<<8);
            g.wh(IO,mode|(0x100<<bg));
            for(int j=0;j<0x3000;j+=2)g.wh(VRAM+j,0x0b05);
            for(int j=0x8000;j<(bank<<11);j+=2)g.wh(VRAM+j,0x0802);
            for(int j=bank<<11;j<0x10000;j+=2)g.wh(VRAM+j,0x0903);
            for(int j=0x10000;j<0x15000;j+=2)g.wh(VRAM+j,0x0a04);
            int[] color={0,0,0x1084,0x2108,0x318c,0x4210,0,0,0x5294,0x6318,0x739c,0x7fff};
            for(int n=0;n<color.length;n++)if(color[n]!=0){
                g.wh(0x05000000+2*n,color[n]);
                for(int j=0;j<64;j+=2)g.wh(VRAM+0x4000+64*n+j,n*257);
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
const line=(a,b)=>(pixel(a).repeat(8)+pixel(b).repeat(8)).repeat(15);
function fixtures(){
    const rows=[],expected=[],wrapped=[];
    const l=[line(0x1084,0x5294),line(0x2108,0x6318),line(0x318c,0x739c),line(0x4210,0x7fff)];
    for(let thumb=0;thumb<2;thumb++)for(let blank=0;blank<2;blank++)
    for(const [mode,bg] of [[1,2],[2,2],[2,3]])for(const [size,bank] of [[3,28],[2,31],[3,30],[3,31]])
    for(let selected=0;selected<2;selected++){
        const cut=blank?73:21,change=selected?cut+blank:160;
        rows.push([thumb,blank,cut,mode,bg,size,bank,selected].join(" "));
        const before=l[0].repeat(change)+l[1].repeat(Math.max(0,64-change));
        expected.push(before+l[2].repeat(160-Math.max(64,change)));
        wrapped.push(before+l[3].repeat(160-Math.max(64,change)));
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
    const file=path.join(tmp,"AffineMapApertureProbe.java");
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
        check(run(java,["-Xmx96m","-cp",classes,"com.gba2apk.game.AffineMapApertureProbe",p.toString(16),matrix]),rows,process.env.AFFINE_MAP_BASELINE?wrapped:expected,"detached JVM "+off);
    }
    assert.equal(wrapped.filter((s,i)=>s!==expected[i]).length,48);
    console.log(process.env.AFFINE_MAP_BASELINE?
        "APKC_GBA_AFFINE_MAP_BASELINE_WRAPS 96/192 cases disagree with stock at the boundary":
        "APKC_GBA_AFFINE_MAP_APERTURE_OK 192 cases 7372800 exact pixels per runtime");
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
