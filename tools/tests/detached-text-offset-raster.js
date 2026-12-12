"use strict";
// Text BG offset latching, screenblock topology, flip flags, and palette banks.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
    path=require("node:path"),{execFileSync}=require("node:child_process");
const root=path.resolve(__dirname,"../.."),tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-text-offset-")),
    oracle=process.argv[2]&&path.resolve(process.argv[2]),java=process.env.JAVA_HOME?
        path.join(process.env.JAVA_HOME,"bin/java"):"java";
const run=(bin,args)=>execFileSync(bin,args,{cwd:root,timeout:60000,encoding:"utf8",maxBuffer:4*1024*1024}).trim();
const src=d=>fs.readdirSync(d).filter(n=>n.endsWith(".java")).map(n=>path.join(d,n));
const probe=`
package com.gba2apk.game;
import java.io.*;
import java.nio.file.*;
import java.util.Arrays;
public final class TextOffsetProbe {
    private static int color(int i){return (i&3)*10+((i>>2&3)*10<<5)+((i>>4&3)*10<<10);}
    private static int index(int l,int t,int x,int y){return (t*23+x*5+y*9+(x^y)*3)&(l==0?15:63);}
    public static void main(String[] args) throws Exception {
        if(!Program.NO_CARTRIDGE)throw new AssertionError("expected detached program");
        int p=Integer.parseUnsignedInt(args[0],16);
        Path snapshot=Paths.get(args[1]+".state");
        int checks=0;
        try(BufferedReader rows=new BufferedReader(new FileReader(args[1]))) {
            for(String line;(line=rows.readLine())!=null;){
                String[] a=line.split(" ");
                int thumb=Integer.parseInt(a[0]),layout=Integer.parseInt(a[1]),cut=Integer.parseInt(a[2]);
                int axis=Integer.parseInt(a[3]),old=Integer.parseInt(a[4],16),next=Integer.parseInt(a[5],16);
                int bg=layout==0?0:3,wide=layout==0?64:32;
                int io=0x04000000,vram=0x06000000,pal=0x05000000,offset=io+16+4*bg,address=offset+2*axis,sibling=offset+2*(1-axis);
                Game g=new Game(new byte[0]);
                if(g.rom.length!=0)throw new AssertionError("ROM attached");
                g.wh(io,0x100<<bg);
                g.wh(io+8+2*bg,layout==0?0xd000:0x9080);
                for(int i=0;i<256;i++)g.wh(pal+i*2,color(i==0?63:i&63));
                g.wh(address,old);g.wh(sibling,251);
                for(int t=0;t<64;t++)for(int y=0;y<8;y++) {
                    int span=layout==0?4:8,stride=layout==0?4:8;
                    for(int x=0;x<span;x+=2){
                        int step=layout==0?2:1,s=layout==0?4:8;
                        int word=index(layout,t,x*step,y)|(index(layout,t,x*step+1,y)<<s);
                        if(layout==0)word|=index(layout,t,x*step+2,y)<<8|index(layout,t,x*step+3,y)<<12;
                        g.wh(vram+t*stride*8+y*stride+x,word);
                    }
                }
                for(int y=0;y<64;y++)for(int x=0;x<wide;x++){
                    int sector=(x>>5)+(y>>5)*(wide>>5);
                    int tile=(x*13+y*17+sector*23)&63,flip=(x&1)*1024+(y&1)*2048;
                    int bank=layout==0?(x+y*3)&15:0;
                    g.wh(vram+0x8000+2*(sector*1024+(y&31)*32+(x&31)),tile|flip|(bank<<12));
                }
                final boolean[] changed={false};
                final boolean checkBoundary=checks++%7==0;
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
                    g.R[0]=address;g.R[1]=next;
                    if(Program.run(g,site|thumb)<=0)throw new AssertionError("missing lowered register store");
                    g.R[15]=saved;g.CPSR=state;
                };
                g.stepFrame(20000);
                if(!changed[0])throw new AssertionError("missed visible row");
                StringBuilder output=new StringBuilder();
                for(int y=0;y<160;y++){
                    for(int x=0;x<240;x++){
                        int c=g.rgb[y*240+x];
                        int r=c>>>19&31,gr=c>>>11&31,b=c>>>3&31;
                        if(r%10!=0||gr%10!=0||b%10!=0)throw new AssertionError("unexpected RGB555 pixel");
                        r/=10;gr/=10;b/=10;
                        output.append((char)(33+r+gr*4+b*16));
                    }
                }
                System.out.println(output);
                if(checkBoundary){
                    g.blockObserver=null;
                    Headless.checkpointOutsideRaster(g,snapshot,true);
                    Game resumed=new Game(new byte[0]);
                    Headless.checkpointOutsideRaster(resumed,snapshot,false);
                    int latch= (resumed.io[address-io]&255)|((resumed.io[address-io+1]&1)<<8);
                    int other=(resumed.io[sibling-io]&255)|((resumed.io[sibling-io+1]&1)<<8);
                    if(resumed.frames()!=g.frames()||latch!=(next&511)||other!=251||!Arrays.equals(resumed.rgb,g.rgb))
                        throw new AssertionError("boundary checkpoint lost the completed frame or effective register pair");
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
    for(let thumb=0;thumb<2;thumb++)for(let l=0;l<2;l++)
    for(let axis=0;axis<2;axis++)for(const [cut,old,next] of [[1,0,0xfeff],[27,0x1ff,0xf001],[63,8,0xe1fd],[79,254,0xab09],
                                [99,0x1fe,257],[137,0x5a09,0x7809],[159,10,255]]){
        rows.push([thumb,l,cut,axis,old.toString(16),next.toString(16)].join(" "));
        const bits=[],wide=l===0?64:32;
        for(let y=0;y<160;y++)for(let x=0;x<240;x++){
            const active=y<cut?old:next;
            const u=(x+(axis===0?active:251))&(wide*8-1),v=(y+(axis===1?active:251))&511,
                tx=u>>3,ty=v>>3,sector=(tx>>5)+(ty>>5)*(wide>>5),
                t=(tx*13+ty*17+sector*23)&63,
                px=(tx&1)?7-(u&7):u&7, py=(ty&1)?7-(v&7):v&7,
                i=(t*23+px*5+py*9+(px^py)*3)&(l===0?15:63);
            const rgb=i===0?63:l===0?(((tx+ty*3)*16+i)&63):i;
            bits.push(String.fromCharCode(33+rgb));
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
    const check=path.join(tmp,"TextOffsetProbe.java");fs.writeFileSync(check,probe);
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
        verify(run(java,["-Xmx96m","-cp",classes,"com.gba2apk.game.TextOffsetProbe",p.toString(16),matrix]),answer,rows,"JVM "+off);
    }
    console.log("112 detached text-offset cases (56 per axis), 4300800 pixels"+(oracle?", 4300800 exact mGBA pixel comparisons":""));
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
