"use strict";
// Visible-line palette writes in unrelated indexed raster paths.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
    path=require("node:path"),{execFileSync}=require("node:child_process");
const root=path.resolve(__dirname,"../.."),tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-palette-line-")),
    oracle=process.argv[2]&&path.resolve(process.argv[2]),java=process.env.JAVA_HOME?
        path.join(process.env.JAVA_HOME,"bin/java"):"java";
const run=(bin,args)=>execFileSync(bin,args,{cwd:root,timeout:60000,encoding:"utf8",maxBuffer:4*1024*1024}).trim();
const src=d=>fs.readdirSync(d).filter(n=>n.endsWith(".java")).map(n=>path.join(d,n));
const probe=`
package com.gba2apk.game;
import java.io.*;
import java.nio.file.*;
import java.util.Arrays;
public final class PaletteWriteProbe {
    private static int color(int i){return (i&3)*10+((i>>2&3)*10<<5)+((i>>4&3)*10<<10);}
    public static void main(String[] args) throws Exception {
        if(!Program.NO_CARTRIDGE)throw new AssertionError("expected detached program");
        int p=Integer.parseUnsignedInt(args[0],16);
        Path snapshot=Paths.get(args[1]+".state");
        try(BufferedReader rows=new BufferedReader(new FileReader(args[1]))) {
            for(String line;(line=rows.readLine())!=null;){
                String[] a=line.split(" ");
                int thumb=Integer.parseInt(a[0]),mode=Integer.parseInt(a[1]),word=Integer.parseInt(a[2]),
                    cut=Integer.parseInt(a[3]),index=Integer.parseInt(a[4]),aColor=Integer.parseInt(a[5]),
                    bColor=Integer.parseInt(a[6]);
                final int pal=0x05000000,vram=0x06000000,io=0x04000000;
                Game g=new Game(new byte[0]);
                if(g.rom.length!=0)throw new AssertionError("ROM attached");
                for(int i=0;i<64;i++)g.wh(pal+2*i,color((i*7+5)&63));
                if(mode==0) {
                    g.wh(io,0x100);g.wh(io+8,0x1000);
                    for(int j=0;j<32;j++)for(int i=0;i<32;i++)g.wh(vram+0x8000+2*(j*32+i),1);
                    for(int y=0;y<8;y++){
                        g.wh(vram+32+y*4,0x3210);g.wh(vram+34+y*4,0x7654);
                    }
                }else{
                    g.wh(io,0x404);
                    g.wh(io+0x20,0x100);g.wh(io+0x26,0x100);
                    for(int y=0;y<160;y++)for(int x=0;x<240;x+=2) {
                        int v=(x+(y>>3))&31;
                        g.wh(vram+240*y+x,v|(((v+1)&31)<<8));
                    }
                }
                final boolean[] changed={false};
                g.blockObserver=key->{
                    if(changed[0]||g.rh(io+6)!=cut||(g.rh(io+4)&2)!=0)return;
                    changed[0]=true;
                    int saved=g.R[15],state=g.CPSR,site=p+16*thumb+8*word;
                    g.CPSR=0xa00000df|(thumb==1?32:0);g.R[15]=site;
                    g.R[0]=pal+index*2;
                    g.R[1]=(color(aColor)|0x8000)|((color(bColor)|0x8000)<<16);
                    if(Program.run(g,site|thumb)<=0)throw new AssertionError("missing translated store");
                    g.CPSR=state;g.R[15]=saved;
                };
                g.stepFrame(20000);
                if(!changed[0])throw new AssertionError("missed visible row");
                StringBuilder output=new StringBuilder();
                for(int i=0;i<240*160;i++){
                    int c=g.rgb[i],r=c>>>19&31,gr=c>>>11&31,b=c>>>3&31;
                    if(r%10!=0||gr%10!=0||b%10!=0)throw new AssertionError("unexpected RGB555 pixel");
                    output.append((char)(33+r/10+gr/10*4+b/10*16));
                }
                System.out.println(output);
                if(cut==8){
                    g.blockObserver=null;
                    Headless.checkpointOutsideRaster(g,snapshot,true);
                    Game resumed=new Game(new byte[0]);
                    Headless.checkpointOutsideRaster(resumed,snapshot,false);
                    if(resumed.frames()!=g.frames()||!Arrays.equals(resumed.rgb,g.rgb))
                        throw new AssertionError("checkpoint lost the mixed-palette frame");
                    g.stepFrame(20000);resumed.stepFrame(20000);
                    if(!Arrays.equals(resumed.rgb,g.rgb))
                        throw new AssertionError("different next frame after checkpoint");
                    Files.delete(snapshot);
                }
            }
        }
    }
}
`;
function fixtures(){
    const rows=[],answer=[];
    for(let thumb=0;thumb<2;thumb++)for(const mode of [0,4])for(let word=0;word<2;word++)
    for(const [cut,which,a,b] of [[1,0,42,12],[8,2,22,55],[127,0,25,19],[159,2,43,61]]){
        const index=which*(mode===0?1:10);
        rows.push([thumb,mode,word,cut,index,a,b].join(" "));
        const pixels=[];
        for(let y=0;y<160;y++)for(let x=0;x<240;x++){
            const i=mode===0?x&7:(x+(y>>3))&31;
            const p=y>=cut&&i===index?a:y>=cut&&word&&i===index+1?b:(i*7+5)&63;
            pixels.push(String.fromCharCode(33+p));
        }
        answer.push(pixels.join(""));
    }
    return {rows,answer};
}
function verify(actual,answer,rows,label){
    const lines=actual.split("\n");
    assert.equal(lines.length,answer.length);
    for(let i=0;i<answer.length;i++){
        const first=[...lines[i]].findIndex((pixel,j)=>pixel!==answer[i][j]);
        assert.equal(lines[i].length,answer[i].length,rows[i]);
        assert.equal(first,-1,`${label}: ${rows[i]}, pixel x=${first%240}, y=${Math.floor(first/240)}`);
    }
}
try{
    const check=path.join(tmp,"PaletteWriteProbe.java");fs.writeFileSync(check,probe);
    for(const off of [0x188,0x450]){
        const cart=path.join(tmp,"synth.gba"),profile=path.join(tmp,"profile.json"),gen=path.join(tmp,"gen"+off),
            classes=path.join(tmp,"classes"+off),matrix=path.join(tmp,"rows"),rom=Buffer.alloc(0x4000,255),
            {rows,answer}=fixtures(),p=0x08000000+off;
        rom.writeUInt32LE(0xea00002e,0);rom[0xb2]=0x96;
        for(let n=0;n<31;n++)rom.writeUInt32LE(0xe1a08008,0xc0+n*4);
        rom.writeUInt32LE(0xeaffffdf,0xc0+31*4);
        rom.writeUInt32LE(0xe1c010b0,off);rom.writeUInt32LE(0xeafffffe,off+4);
        rom.writeUInt32LE(0xe5801000,off+8);rom.writeUInt32LE(0xeafffffe,off+12);
        rom.writeUInt16LE(0x8001,off+16);rom.writeUInt16LE(0xe7fe,off+18);
        rom.writeUInt16LE(0x6001,off+24);rom.writeUInt16LE(0xe7fe,off+26);
        fs.writeFileSync(cart,rom);fs.writeFileSync(matrix,rows.join("\n")+"\n");
        fs.writeFileSync(profile,JSON.stringify({seeds:[p,p+8,p+17,p+25],relocations:[],observed:[]}));
        if(oracle)verify(run(oracle,[cart,p.toString(16),matrix]),answer,rows,"mGBA "+off);
        run(process.execPath,["tools/recompiler.js",cart,"64","--profile",profile,"--java-dir",gen,"--no-cartridge","--audit",path.join(tmp,"audit"+off+".json")]);
        fs.unlinkSync(cart);fs.mkdirSync(classes);
        run(java,["-Xmx300m","-XX:ActiveProcessorCount=2","-m","jdk.compiler/com.sun.tools.javac.Main","-source","8","-target","8",
            "-d",classes,...src(gen),...src(path.join(root,"java/src/com/gba2apk/game")),path.join(root,"java/tests/Headless.java"),check]);
        verify(run(java,["-Xmx96m","-cp",classes,"com.gba2apk.game.PaletteWriteProbe",p.toString(16),matrix]),answer,rows,"JVM "+off);
    }
    console.log("64 detached palette raster cases, 2457600 pixels"+(oracle?", 2457600 exact mGBA pixel comparisons":""));
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
