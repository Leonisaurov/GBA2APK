"use strict";
// Compare bitmap selection by DISPCNT bit 4 with both pages present.
// Include mode 3's single-page control, mode 4 transparency and mode 5 clipping.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
    path=require("node:path"),{execFileSync}=require("node:child_process");
const root=path.resolve(__dirname,"../.."),tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-bitmap-page-")),
    oracle=process.argv[2]&&path.resolve(process.argv[2]),java=process.env.JAVA_HOME?
        path.join(process.env.JAVA_HOME,"bin/java"):"java";
const run=(bin,args)=>execFileSync(bin,args,{cwd:root,timeout:60000,encoding:"utf8",maxBuffer:4*1024*1024}).trim();
const src=d=>fs.readdirSync(d).filter(n=>n.endsWith(".java")).map(n=>path.join(d,n));
const probe=`
package com.gba2apk.game;
import java.io.*;
import java.nio.file.*;
import java.util.Arrays;
public final class BitmapPageProbe {
    public static void main(String[] args) throws Exception {
        if(!Program.NO_CARTRIDGE)throw new AssertionError("expected detached program");
        int p=Integer.parseUnsignedInt(args[0],16);
        Path snapshot=Paths.get(args[1]+".state");
        int checks=0;
        try(BufferedReader rows=new BufferedReader(new FileReader(args[1]))) {
            for(String line;(line=rows.readLine())!=null;){
                String[] a=line.split(" ");
                int thumb=Integer.parseInt(a[0]),display=Integer.parseInt(a[1]),cut=Integer.parseInt(a[2]);
                int old=Integer.parseInt(a[3],16),next=Integer.parseInt(a[4],16),address=0x04000000;
                int mode=0x400|display;
                Game g=new Game(new byte[0]);
                if(g.rom.length!=0)throw new AssertionError("ROM attached");
                g.wh(0x05000000,0x7fff);g.wh(0x05000002,0x001f);g.wh(0x05000004,0x7c00);
                g.wh(address,mode|old);
                g.wh(0x04000020,0x0100);g.wh(0x04000026,0x0100);
                if(display==4){
                    for(int i=0;i<240*160;i+=2){
                        g.wh(0x06000000+i,i%240<8?0:0x0101);
                        g.wh(0x0600a000+i,i%240>=232?0:0x0202);
                    }
                }else{
                    int w=display==3?240:160,h=display==3?160:128;
                    for(int i=0;i<w*h;i++){
                        g.wh(0x06000000+i*2,i%w<8?0:0x001f);
                        if(display==5)g.wh(0x0600a000+i*2,i%w>=152?0:0x7c00);
                    }
                }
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
                    int saved=g.R[15],state=g.CPSR,site=p+8*thumb;
                    g.CPSR=0xa00000df|(thumb==1?32:0);g.R[15]=site;
                    g.R[0]=address;g.R[1]=mode|next;
                    if(Program.run(g,site|thumb)<=0)throw new AssertionError("missing lowered register store");
                    g.R[15]=saved;g.CPSR=state;
                };
                g.stepFrame(20000);
                if(!changed[0])throw new AssertionError("missed visible row");
                StringBuilder output=new StringBuilder();
                for(int y=0;y<160;y++){
                    for(int x=0;x<240;x++){
                        int c=g.rgb[y*240+x];
                        switch(c){
                        case 0xffff0000:output.append('R');break;
                        case 0xff0000ff:output.append('B');break;
                        case 0xff000000:output.append('K');break;
                        case 0xffffffff:output.append('W');break;
                        default:throw new AssertionError("unexpected pixel "+Integer.toHexString(c));
                        }
                    }
                }
                System.out.println(output);
                if(checkBoundary){
                    g.blockObserver=null;
                    Headless.checkpointOutsideRaster(g,snapshot,true);
                    Game resumed=new Game(new byte[0]);
                    Headless.checkpointOutsideRaster(resumed,snapshot,false);
                    if(resumed.frames()!=g.frames()||resumed.rh(address)!=(mode|next)||!Arrays.equals(resumed.rgb,g.rgb))
                        throw new AssertionError("boundary checkpoint lost the completed frame or selected bitmap page");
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
    for(let thumb=0;thumb<2;thumb++)for(let mode=3;mode<=5;mode++)
    for(const [cut,old,next] of [[29,0,16],[29,16,0],[91,0,16],[91,16,0],
                                [135,16,16],[135,0,0],[135,0,16]]){
        rows.push([thumb,mode,cut,old.toString(16),next.toString(16)].join(" "));
        const bits=[];
        for(let y=0;y<160;y++)for(let x=0;x<240;x++){
            const page=mode!==3&&(y<cut?old:next);
            bits.push(mode===5&&(y>=128||x>=160)?"W":(page?x>=(mode===4?232:152):x<8)?
                (mode===4?"W":"K"):(page?"B":"R"));
        }
        answer.push(bits.join(""));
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
    const check=path.join(tmp,"BitmapPageProbe.java");fs.writeFileSync(check,probe);
    for(const off of [0x180,0x434]){
        const cart=path.join(tmp,"synth.gba"),profile=path.join(tmp,"profile.json"),gen=path.join(tmp,"gen"+off),
            classes=path.join(tmp,"classes"+off),matrix=path.join(tmp,"rows"),rom=Buffer.alloc(0x4000,255),
            {rows,answer}=fixtures(),p=0x08000000+off;
        rom.writeUInt32LE(0xea00002e,0);rom[0xb2]=0x96;
        for(let n=0;n<31;n++)rom.writeUInt32LE(0xe1a08008,0xc0+n*4);
        rom.writeUInt32LE(0xeaffffdf,0xc0+31*4);
        rom.writeUInt32LE(0xe1c010b0,off);rom.writeUInt32LE(0xeafffffe,off+4);
        rom.writeUInt16LE(0x8001,off+8);rom.writeUInt16LE(0xe7fe,off+10);
        fs.writeFileSync(cart,rom);fs.writeFileSync(matrix,rows.join("\n")+"\n");
        fs.writeFileSync(profile,JSON.stringify({seeds:[p,p+9],relocations:[],observed:[]}));
        if(oracle)verify(run(oracle,[cart,p.toString(16),matrix]),answer,rows,"mGBA "+off);
        run(process.execPath,["tools/recompiler.js",cart,"64","--profile",profile,"--java-dir",gen,"--no-cartridge","--audit",path.join(tmp,"audit"+off+".json")]);
        fs.unlinkSync(cart);fs.mkdirSync(classes);
        run(java,["-Xmx300m","-XX:ActiveProcessorCount=2","-m","jdk.compiler/com.sun.tools.javac.Main","-source","8","-target","8",
            "-d",classes,...src(gen),...src(path.join(root,"java/src/com/gba2apk/game")),path.join(root,"java/tests/Headless.java"),check]);
        verify(run(java,["-Xmx96m","-cp",classes,"com.gba2apk.game.BitmapPageProbe",p.toString(16),matrix]),answer,rows,"JVM "+off);
    }
    console.log("84 detached bitmap-page cases, 3225600 pixels"+(oracle?", 3225600 exact mGBA pixel comparisons":""));
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
