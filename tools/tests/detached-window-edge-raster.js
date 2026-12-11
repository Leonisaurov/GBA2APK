"use strict";
// Exact clipping, wrapping and byte-lane writes to WINDOW bounds.
// Only backdrop brighten is enabled inside the selected window.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
    path=require("node:path"),{execFileSync}=require("node:child_process");
const root=path.resolve(__dirname,"../.."),tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-window-edge-")),
    oracle=process.argv[2]&&path.resolve(process.argv[2]),java=process.env.JAVA_HOME?
        path.join(process.env.JAVA_HOME,"bin/java"):"java";
const run=(bin,args)=>execFileSync(bin,args,{cwd:root,timeout:60000,encoding:"utf8",maxBuffer:4*1024*1024}).trim();
const src=d=>fs.readdirSync(d).filter(n=>n.endsWith(".java")).map(n=>path.join(d,n));
const probe=`
package com.gba2apk.game;
import java.io.*;
import java.nio.file.*;
import java.util.Arrays;
public final class WindowEdgeProbe {
    public static void main(String[] args) throws Exception {
        if(!Program.NO_CARTRIDGE)throw new AssertionError("expected detached program");
        int p=Integer.parseUnsignedInt(args[0],16);
        Path snapshot=Paths.get(args[1]+".state");
        int checks=0;
        try(BufferedReader rows=new BufferedReader(new FileReader(args[1]))) {
            for(String line;(line=rows.readLine())!=null;){
                String[] a=line.split(" ");
                int thumb=Integer.parseInt(a[0]),win=Integer.parseInt(a[1]),axis=Integer.parseInt(a[2]);
                int cut=Integer.parseInt(a[3]),old=Integer.parseInt(a[4],16),next=Integer.parseInt(a[5],16);
                int lane=Integer.parseInt(a[6]),address=0x04000040+axis*4+win*2;
                Game g=new Game(new byte[0]);
                if(g.rom.length!=0)throw new AssertionError("ROM attached");
                g.wh(0x05000000,0x001f);g.wh(0x04000000,0x2000<<win);
                g.wh(0x04000040+win*2,0x00f0);g.wh(0x04000044+win*2,0x00a0);
                g.wh(address,old);g.wh(0x04000048,win==0?32:8192);
                g.wh(0x0400004a,0);g.wh(0x04000050,0x00a0);g.wh(0x04000054,16);
                final boolean[] changed={false};
                final boolean checkBoundary=checks++==0;
                g.blockObserver=key->{
                    if(changed[0]||g.rh(0x04000006)!=cut||(g.rh(0x04000004)&2)!=0)return;
                    changed[0]=true;
                    if(checkBoundary){
                        try{
                            Headless.checkpointOutsideRaster(g,snapshot,true);
                            throw new AssertionError("mid-frame raster checkpoint accepted");
                        }catch(IOException expected){
                            if(!expected.getMessage().contains("raster activo")||Files.exists(snapshot))
                                throw new AssertionError(expected);
                        }catch(Exception unexpected){throw new AssertionError(unexpected);}
                    }
                    int saved=g.R[15],state=g.CPSR,site=p+8*thumb+(lane==2?0:16);
                    g.CPSR=0xa00000df|(thumb==1?32:0);g.R[15]=site;
                    g.R[0]=address+(lane==2?0:lane);g.R[1]=lane==2?next:(next>>>(8*lane))&255;
                    if(Program.run(g,site|thumb)<=0)throw new AssertionError("missing lowered register store");
                    g.R[15]=saved;g.CPSR=state;
                };
                g.stepFrame(20000);
                if(!changed[0])throw new AssertionError("missed visible row");
                StringBuilder output=new StringBuilder();
                for(int y=0;y<160;y++){
                    int red=0xffff0000,white=0xffffffff;
                    for(int x=0;x<240;x++){
                        int c=g.rgb[y*240+x];
                        if(c!=red&&c!=white)throw new AssertionError("unexpected backdrop color "+Integer.toHexString(c));
                        output.append(c==white?'1':'0');
                    }
                }
                System.out.println(output);
                if(checkBoundary){
                    g.blockObserver=null;
                    Headless.checkpointOutsideRaster(g,snapshot,true);
                    Game resumed=new Game(new byte[0]);
                    Headless.checkpointOutsideRaster(resumed,snapshot,false);
                    if(resumed.frames()!=g.frames()||!Arrays.equals(resumed.rgb,g.rgb))
                        throw new AssertionError("boundary checkpoint lost the completed frame or live bounds");
                    g.stepFrame(20000);resumed.stepFrame(20000);
                    if(!Arrays.equals(resumed.rgb,g.rgb))
                        throw new AssertionError("different next frame after resuming checkpoint");
                    Files.delete(snapshot);
                }
            }
        }
    }
}
`;
function fixtures(){
    const rows=[],answer=[];
    for(let thumb=0;thumb<2;thumb++)for(let win=0;win<2;win++)for(let axis=0;axis<2;axis++){
        const size=axis?160:240;
        const b=(a,z)=>(a<<8)|z;
        // Deliberately separate x=239's mGBA 0.10.5 mismatch for the
        // horizontal byte write ef00 -> efef from this parity matrix.
        // This matrix is not evidence of physical PPU behavior for that case.
        for(const [old,next,lane] of [
            [b(16,size-1),b(16,size+1),0], // end clipped, high byte survives
            [b(size-1,18),b(size+1,18),1], // wrapped tail disappears
            [b(16,16),b(16,16),2],         // empty, neither full nor wrapped
            [b(size+1,size+8),b(size+8,size+1),2], // both off-screen, empty then all
            [b(0,size),b(size,18),2],      // boundary high: only wrapped head
            [b(size-2,0),b(size-2,20),0], // grow wrapped head without moving start
        ]){
            const cut=63+win*17;
            rows.push([thumb,win,axis,cut,old.toString(16),next.toString(16),lane].join(" "));
            const bits=[];
            for(let y=0;y<160;y++)for(let x=0;x<240;x++){
                const v=y<cut?old:next,pos=axis?y:x,start=v>>>8,end=v&255;
                bits.push((start<=end?pos>=start&&pos<end:pos>=start||pos<end)?"1":"0");
            }
            answer.push(bits.join(""));
        }
    }
    return {rows,answer};
}
function verify(actual,y,rows,label){
    const lines=actual.split("\n");assert.equal(lines.length,y.length);
    for(let i=0;i<y.length;i++){
        const first=[...lines[i]].findIndex((pixel,x)=>pixel!==y[i][x]);
        assert.equal(lines[i].length,y[i].length,rows[i]);
        assert.equal(first,-1,`${label}: ${rows[i]}, pixel x=${first%240}, y=${Math.floor(first/240)}`);
    }
}
try{
    const check=path.join(tmp,"WindowEdgeProbe.java");fs.writeFileSync(check,probe);
    for(const off of [0x180,0x434]){
        const cart=path.join(tmp,"synth.gba"),profile=path.join(tmp,"profile.json"),gen=path.join(tmp,"gen"+off),
            classes=path.join(tmp,"classes"+off),matrix=path.join(tmp,"rows"),rom=Buffer.alloc(0x4000,255),
            {rows,answer}=fixtures(),p=0x08000000+off;
        rom.writeUInt32LE(0xea00002e,0);rom[0xb2]=0x96;
        for(let n=0;n<31;n++)rom.writeUInt32LE(0xe1a08008,0xc0+n*4);
        rom.writeUInt32LE(0xeaffffdf,0xc0+31*4);
        rom.writeUInt32LE(0xe1c010b0,off);rom.writeUInt32LE(0xeafffffe,off+4);
        rom.writeUInt16LE(0x8001,off+8);rom.writeUInt16LE(0xe7fe,off+10);
        rom.writeUInt32LE(0xe5c01000,off+16);rom.writeUInt32LE(0xeafffffe,off+20);
        rom.writeUInt16LE(0x7001,off+24);rom.writeUInt16LE(0xe7fe,off+26);
        fs.writeFileSync(cart,rom);fs.writeFileSync(matrix,rows.join("\n")+"\n");
        fs.writeFileSync(profile,JSON.stringify({seeds:[p,p+9,p+16,p+25],relocations:[],observed:[]}));
        if(oracle)verify(run(oracle,[cart,p.toString(16),matrix]),answer,rows,"mGBA "+off);
        run(process.execPath,["tools/recompiler.js",cart,"64","--profile",profile,"--java-dir",gen,"--no-cartridge","--audit",path.join(tmp,"audit"+off+".json")]);
        fs.unlinkSync(cart);fs.mkdirSync(classes);
        run(java,["-Xmx300m","-XX:ActiveProcessorCount=2","-m","jdk.compiler/com.sun.tools.javac.Main","-source","8","-target","8",
            "-d",classes,...src(gen),...src(path.join(root,"java/src/com/gba2apk/game")),path.join(root,"java/tests/Headless.java"),check]);
        verify(run(java,["-Xmx96m","-cp",classes,"com.gba2apk.game.WindowEdgeProbe",p.toString(16),matrix]),answer,rows,"JVM "+off);
    }
    console.log("96 detached window edge cases, 3686400 pixel masks"+(oracle?", 3686400 exact mGBA pixel comparisons":""));
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
