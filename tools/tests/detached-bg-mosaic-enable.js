"use strict";
// Visible-line writes to BGCNT mosaic enable, with a stable 3×4 size.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
    path=require("node:path"),{execFileSync}=require("node:child_process");
const root=path.resolve(__dirname,"../.."),tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-bg-mosaic-enable-")),
    oracle=process.argv[2]&&path.resolve(process.argv[2]),java=process.env.JAVA_HOME?
        path.join(process.env.JAVA_HOME,"bin/java"):"java";
assert(oracle,"pass compiled bg-mosaic-enable-mgba-oracle.c");
const run=(bin,args)=>execFileSync(bin,args,{cwd:root,timeout:60000,encoding:"utf8",maxBuffer:4*1024*1024}).trim();
const src=d=>fs.readdirSync(d).filter(n=>n.endsWith(".java")).map(n=>path.join(d,n));
const probe=`
package com.gba2apk.game;
import java.io.*;
public final class BgMosaicEnableProbe {
    private static int color(int i){return (i&3)*10+((i>>2&3)*10<<5)+((i>>4&3)*10<<10);}
    public static void main(String[] args) throws Exception {
        if(!Program.NO_CARTRIDGE)throw new AssertionError("expected detached program");
        int p=Integer.parseUnsignedInt(args[0],16);
        try(BufferedReader rows=new BufferedReader(new FileReader(args[1]))) {
            for(String line;(line=rows.readLine())!=null;){
                String[] a=line.split(" ");
                int thumb=Integer.parseInt(a[0]),mode=Integer.parseInt(a[1]),enable=Integer.parseInt(a[2]),
                    cut=Integer.parseInt(a[3]),old=Integer.parseInt(a[4]),next=Integer.parseInt(a[5]);
                final int pal=0x05000000,vram=0x06000000,io=0x04000000;
                Game g=new Game(new byte[0]);
                if(g.rom.length!=0)throw new AssertionError("ROM attached");
                for(int i=0;i<64;i++)g.wh(pal+2*i,color((i*7+5)&63));
                int bg=mode==0?0:mode==6?3:2;
                boolean affine=mode==2||mode==6;
                int cfg=mode==0?0x1080:affine?0x3200:0;
                g.wh(io+0x4c,0x32);
                g.wh(io+8+2*bg,cfg|old*64);
                if(mode==0) {
                    g.wh(io,0x100);
                    for(int j=0;j<32;j++)for(int i=0;i<32;i++)g.wh(vram+0x8000+2*(j*32+i),1);
                    for(int y=0;y<8;y++){
                        for(int x=0;x<8;x+=2)g.wh(vram+64+y*8+x,((x+y*7)&63)|(((x+1+y*7)&63)<<8));
                    }
                }else if(affine){
                    for(int i=0;i<128;i++)g.wh(vram+0x9000+2*i,0x0101);
                    for(int y=0;y<8;y++)for(int x=0;x<8;x+=2)
                        g.wh(vram+64+8*y+x,((x+y*7)&63)|(((x+1+y*7)&63)<<8));
                    int mat=io+0x20+(bg-2)*0x10;
                    g.wh(mat,0x100);g.wh(mat+6,0x100);
                    g.wh(io,2|(1<<(8+bg)));
                }else{
                    g.wh(io,0x400|mode);
                    g.wh(io+0x20,0x100);g.wh(io+0x26,0x100);
                    int wide=mode==5?160:240,high=mode==5?128:160;
                    if(mode==4)for(int y=0;y<high;y++)for(int x=0;x<wide;x+=2) {
                        int v=(x+y*7)&63;
                        g.wh(vram+wide*y+x,v|(((v+1)&63)<<8));
                    } else for(int y=0;y<high;y++)for(int x=0;x<wide;x++)
                        g.wh(vram+2*(wide*y+x),color((x+y*7)&63));
                }
                final boolean[] changed={false};
                g.blockObserver=key->{
                    if(changed[0]||g.rh(io+6)!=cut||(g.rh(io+4)&2)!=0)return;
                    changed[0]=true;
                    int saved=g.R[15],state=g.CPSR,site=p+8*thumb;
                    g.CPSR=0xa00000df|(thumb==1?32:0);g.R[15]=site;
                    g.R[0]=io+8+2*bg;
                    g.R[1]=cfg|next*64;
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
            }
        }
    }
}
`;
function fixtures(finalOnly=false){
    const rows=[],answer=[];
    for(let thumb=0;thumb<2;thumb++)for(const mode of [0,2,3,4,5,6])
    for(const [cut,old,next] of [[5,0,1],[127,1,0],[159,1,1],[34,0,0]]){
        rows.push([thumb,mode,0,cut,old,next].join(" "));
        const pixels=[],tile=[0,2,6].includes(mode);
        for(let y=0;y<160;y++)for(let x=0;x<240;x++){
            const enable=!finalOnly&&y<cut?old:next;
            const u=enable?x-x%3:x,v=enable?y-y%4:y;
            const i=tile?((u&7)+(v&7)*7)&63:(u+v*7)&63;
            const color=tile||mode===4?(i*7+5)&63:
                mode===5&&(u>=160||v>=128)?5:i;
            pixels.push(String.fromCharCode(33+color));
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
    const check=path.join(tmp,"BgMosaicEnableProbe.java");fs.writeFileSync(check,probe);
    for(const off of [0x188,0x450]){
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
        verify(run(oracle,[cart,p.toString(16),matrix]),answer,rows,"mGBA "+off);
        run(process.execPath,["tools/recompiler.js",cart,"64","--profile",profile,"--java-dir",gen,"--no-cartridge","--audit",path.join(tmp,"audit"+off+".json")]);
        fs.unlinkSync(cart);fs.mkdirSync(classes);
        run(java,["-Xmx300m","-XX:ActiveProcessorCount=2","-m","jdk.compiler/com.sun.tools.javac.Main","-source","8","-target","8",
            "-d",classes,...src(gen),...src(path.join(root,"java/src/com/gba2apk/game")),check]);
        const actual=run(java,["-Xmx96m","-cp",classes,"com.gba2apk.game.BgMosaicEnableProbe",p.toString(16),matrix]);
        if(process.env.BG_MOSAIC_ENABLE_BASELINE){
            const legacy=fixtures(true).answer;
            verify(actual,legacy,rows,"JVM final-enable mutant");
            assert.equal(legacy.filter((pixels,i)=>pixels!==answer[i]).length,24);
        }else verify(actual,answer,rows,"JVM "+off);
    }
    console.log(process.env.BG_MOSAIC_ENABLE_BASELINE?
        "Baseline: final enable disagrees with stock/model in 48/96 cases":
        "96 detached BG mosaic enable cases; 3686400 RGB555 pixels match mGBA and independent model");
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
