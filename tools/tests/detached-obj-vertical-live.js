"use strict";
// Visible-line writes to OBJ vertical mosaic size; horizontal factor is one.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
    path=require("node:path"),{execFileSync}=require("node:child_process");
const root=path.resolve(__dirname,"../.."),tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-mosaic-line-")),
    oracle=process.argv[2]&&path.resolve(process.argv[2]),java=process.env.JAVA_HOME?
        path.join(process.env.JAVA_HOME,"bin/java"):"java";
assert(oracle,"pass compiled obj-vertical-live-mgba-oracle.c");
const run=(bin,args)=>execFileSync(bin,args,{cwd:root,timeout:60000,encoding:"utf8",maxBuffer:4*1024*1024}).trim();
const src=d=>fs.readdirSync(d).filter(n=>n.endsWith(".java")).map(n=>path.join(d,n));
const probe=`
package com.gba2apk.game;
import java.io.*;
public final class VerticalObjLiveProbe {
    private static int color(int i){return (i&3)*10+((i>>2&3)*10<<5)+((i>>4&3)*10<<10);}
    public static void main(String[] args) throws Exception {
        if(!Program.NO_CARTRIDGE)throw new AssertionError("expected detached program");
        int p=Integer.parseUnsignedInt(args[0],16);
        try(BufferedReader rows=new BufferedReader(new FileReader(args[1]))) {
            for(String line;(line=rows.readLine())!=null;){
                String[] a=line.split(" ");
                int thumb=Integer.parseInt(a[0]),mode=Integer.parseInt(a[1]),enable=Integer.parseInt(a[2]),
                    cut=Integer.parseInt(a[3]),old=Integer.parseInt(a[4]),next=Integer.parseInt(a[5]);
                final int pal=0x05000000,vram=0x06010000,io=0x04000000,oam=0x07000000;
                Game g=new Game(new byte[0]);
                if(g.rom.length!=0)throw new AssertionError("ROM attached");
                g.wh(io+0x4c,(old-1)<<12);
                g.wh(pal,color(5));
                for(int i=1;i<=8;i++)g.wh(pal+0x200+2*i,color(i));
                for(int i=0;i<128;i++)g.wh(oam+8*i,0x0200);
                for(int y=0;y<8;y++){
                    int word=(y+1)*0x1111;
                    g.wh(vram+4*y,word);g.wh(vram+4*y+2,word);
                }
                g.wh(oam,mode|enable*0x1000);g.wh(oam+2,32);g.wh(oam+4,0);g.wh(io,0x1040);
                final boolean[] changed={false};
                g.blockObserver=key->{
                    if(changed[0]||g.rh(io+6)!=cut||(g.rh(io+4)&2)!=0)return;
                    changed[0]=true;
                    int saved=g.R[15],state=g.CPSR,site=p+8*thumb;
                    g.CPSR=0xa00000df|(thumb==1?32:0);g.R[15]=site;
                    g.R[0]=io+0x4c;
                    g.R[1]=(next-1)<<12;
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
    for(let thumb=0;thumb<2;thumb++)for(const top of [24,25])for(let enable=0;enable<2;enable++)
    for(const [delta,old,next] of [[3,1,4],[4,4,1],[4,3,3]]){
        const cut=top+delta;
        rows.push([thumb,top,enable,cut,old,next].join(" "));
        const pixels=[];
        for(let y=0;y<160;y++)for(let x=0;x<240;x++){
            const size=!finalOnly&&y<cut?old:next;
            const color=x<32||x>=40||y<top||y>=top+8?5:
                1+(enable?Math.max(0,y-y%size-top):y-top);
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
    const check=path.join(tmp,"VerticalObjLiveProbe.java");fs.writeFileSync(check,probe);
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
        const actual=run(java,["-Xmx96m","-cp",classes,"com.gba2apk.game.VerticalObjLiveProbe",p.toString(16),matrix]);
        if(process.env.OBJ_MOSAIC_BASELINE){
            const legacy=fixtures(true).answer;
            verify(actual,legacy,rows,"JVM final-size mutant");
            assert.equal(legacy.filter((pixels,i)=>pixels!==answer[i]).length,8);
        }else verify(actual,answer,rows,"JVM "+off);
    }
    console.log(process.env.OBJ_MOSAIC_BASELINE?
        "Baseline: stock/model match all 48 cases; Java final-size defect in 16 cases":
        "48 detached OBJ vertical raster cases, 1843200 RGB555 pixels match mGBA and independent geometry");
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
