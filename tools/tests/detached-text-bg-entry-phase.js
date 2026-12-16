"use strict";
// Text BG quadrant crossing with live map entry writes: tile flips,
// 4bpp banks versus 8bpp, and transparent index zero.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
    path=require("node:path"),{execFileSync}=require("node:child_process");
const root=path.resolve(__dirname,"../.."),tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-text-entry-")),
    oracle=process.argv[2]&&path.resolve(process.argv[2]),java=process.env.JAVA_HOME?
        path.join(process.env.JAVA_HOME,"bin/java"):"java";
if(!oracle||process.argv.length!==3)throw new Error("usage: node detached-text-bg-entry-phase.js oracle");
const run=(bin,args)=>execFileSync(bin,args,{cwd:root,timeout:80000,encoding:"utf8",maxBuffer:8*1024*1024}).trim();
const src=d=>fs.readdirSync(d).filter(n=>n.endsWith(".java")).map(n=>path.join(d,n));
const probe=`
package com.gba2apk.game;
import java.nio.file.*;
public final class TextBgEntryPhaseProbe {
    private static final int IO=0x04000000, VRAM=0x06000000;
    public static void main(String[] args) throws Exception {
        if(!Program.NO_CARTRIDGE)throw new AssertionError("not detached");
        int p=Integer.parseUnsignedInt(args[0],16);
        for(String row:Files.readAllLines(Paths.get(args[1]))){
            String[] a=row.split(" ");
            int thumb=Integer.parseInt(a[0]),phase=Integer.parseInt(a[1]),cut=Integer.parseInt(a[2]);
            int size=Integer.parseInt(a[3]),depth=Integer.parseInt(a[4]),base=Integer.parseInt(a[5]);
            int old=Integer.parseInt(a[6]),next=Integer.parseInt(a[7]);
            int addr=VRAM+0x4000+(size==3?0x1800:0x800);
            Game g=new Game(new byte[0]);
            if(g.rom.length!=0)throw new AssertionError("cartridge payload");
            g.wh(IO,0x100);g.wh(IO+8,0x800|(base<<2)|(depth<<7)|(size<<14));
            g.wh(IO+0x10,251);g.wh(IO+0x12,251);
            g.wh(0x05000000,0x6208);g.wh(0x05000002,0x2010);g.wh(0x05000004,0x4108);
            g.wh(0x05000020,0x7fff);g.wh(0x05000022,0x2010);g.wh(0x05000024,0x4108);
            g.wh(0x05000040,0x7fff);g.wh(0x05000042,0x812);g.wh(0x05000044,0x5042);
            for(int y=0;y<8;y++) for(int x=0;x<8;x+=depth==1?2:4){
                int word=0;
                for(int n=0;n<(depth==1?2:4);n++)word|=((x+n+2*y)%3)<<(n*(depth==1?8:4));
                g.wh(VRAM+(base<<14)+(depth==1?64:32)+y*(depth==1?8:4)+(depth==1?x:x/2),word);
            }
            g.wh(addr,old);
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
            if(!written[0]||g.rh(addr)!=next)throw new AssertionError("not written "+row);
            StringBuilder out=new StringBuilder();
            for(int v:g.pixels()){
                int rgb=(v>>>19&31)|((v>>>11&31)<<5)|((v>>>3&31)<<10);
                out.append(rgb==0x6208?'a':rgb==0x2010?'b':rgb==0x4108?'c':rgb==0x812?'d':rgb==0x5042?'e':'!');
            }
            System.out.println(out);
        }
    }
}
`;
function fixtures(finalEntryOnly=false){
    const rows=[],expected=[];
    for(let thumb=0;thumb<2;thumb++)for(let blank=0;blank<2;blank++)
    for(let size=1;size<=3;size++)for(let depth=0;depth<2;depth++)
    for(const [flip,backward] of [[0x400,0],[0x800,1],[0xc00,0],[0,1]]){
        const base=backward?2:0,cut=8;
        const old=backward?(0x2001|flip):0x1001;
        const next=backward?0x1001:(0x2001|flip);
        rows.push([thumb,blank,cut,size,depth,base,old,next].join(" "));
        let pixels="";
        for(let y=0;y<160;y++) for(let x=0;x<240;x++){
            if(x<5||x>=13||y<5||y>=13){pixels+="a";continue;}
            const entry=!finalEntryOnly&&y<cut+blank?old:next;
            const X=(entry&1024)?12-x:x-5,Y=(entry&2048)?12-y:y-5;
            const index=(X+2*Y)%3;
            pixels+=(depth===0&&(entry>>>12)===2?"ade":"abc")[index];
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
            mismatches.push({args:rows[i],x:at%240,y:Math.floor(at/240),actual:got[i][at],expected:expected[i][at]});
            break;
        }
    }
    assert.equal(mismatches.length,0,label+" "+JSON.stringify(mismatches));
}
try{
    const file=path.join(tmp,"TextBgEntryPhaseProbe.java");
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
        check(run(oracle,[cart,p.toString(16),matrix]),rows,expected,"mGBA "+off);
        run(process.execPath,["tools/recompiler.js",cart,"64","--profile",profile,"--java-dir",gen,"--no-cartridge","--audit",path.join(tmp,"audit"+off+".json")]);
        fs.unlinkSync(cart);fs.mkdirSync(classes);
        run(java,["-Xmx300m","-XX:ActiveProcessorCount=2","-m","jdk.compiler/com.sun.tools.javac.Main","-source","8","-target","8",
            "-d",classes,...src(gen),...src(path.join(root,"java/src/com/gba2apk/game")),file]);
        check(run(java,["-Xmx96m","-cp",classes,"com.gba2apk.game.TextBgEntryPhaseProbe",p.toString(16),matrix]),rows,expected,"detached JVM "+off);
        if(off===0x180){
            // Negative control: text BG captures the last VRAM generation for
            // every line. Compile this local mutant, never the production file.
            const srcPath=path.join(root,"java/src/com/gba2apk/game/Game.java");
            const normal=fs.readFileSync(srcPath,"utf8"),from=normal.indexOf("private void tiles("),
                to=normal.indexOf("private void affine(",from);
            assert.ok(from>=0&&to>from);
            const tiles=normal.slice(from,to);
            const mutation="byte[][] video=layerVideo(raster,y);";
            assert.equal(tiles.split(mutation).length,2);
            const altered=path.join(tmp,"Game.java"),mutantClasses=path.join(tmp,"mutants"),
                witness=path.join(tmp,"negative");
            fs.mkdirSync(mutantClasses);
            fs.writeFileSync(altered,normal.slice(0,from)+tiles.replace(mutation,
                "byte[][] video=layerVideo(null,y);")+normal.slice(to));
            fs.writeFileSync(witness,rows[0]+"\n");
            run(java,["-Xmx300m","-XX:ActiveProcessorCount=2","-m","jdk.compiler/com.sun.tools.javac.Main",
                "-source","8","-target","8","-cp",classes,"-d",mutantClasses,altered]);
            const output=run(java,["-Xmx96m","-cp",mutantClasses+path.delimiter+classes,
                "com.gba2apk.game.TextBgEntryPhaseProbe",p.toString(16),witness]);
            assert.equal(output,fixtures(true).expected[0],"negative control must show final bits in old rows");
            assert.notEqual(output,expected[0],"negative control must lose the old map entry");
        }
    }
    console.log("APKC_GBA_TEXT_BG_ENTRY_SCANLINE_PHASE_OK 192 cases 7372800 exact pixels per runtime");
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
