"use strict";
// Immediate/HBlank/VBlank DMA crosses both edges of bitmap's unselected VRAM window.
// Real ARM/Thumb MMIO stores arm synthetic transfers, no shipped cartridge.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
    path=require("node:path"),{execFileSync}=require("node:child_process");
const root=path.resolve(__dirname,"../.."),tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-dma-vram-alias-")),
    oracle=process.argv[2]&&path.resolve(process.argv[2]),java=process.env.JAVA_HOME?
        path.join(process.env.JAVA_HOME,"bin/java"):"java";
const run=(bin,args)=>execFileSync(bin,args,{cwd:root,timeout:60000,encoding:"utf8"}).trim();
const src=d=>fs.readdirSync(d).filter(n=>n.endsWith(".java")).map(n=>path.join(d,n));
const hex=(x,n=8)=>(x>>>0).toString(16).padStart(n,"0");
const probe=`
package com.gba2apk.game;
import java.io.*;
public final class DmaVramModeAliasProbe {
    static void store(Game g,int site,int thumb,int address,int value) {
        g.CPSR=0xa00000df|(thumb==1?32:0);g.R[15]=site;
        g.R[0]=address;g.R[1]=value;
        if(Program.run(g,site|thumb)<=0)throw new AssertionError("missing lowered store");
    }
    static class Fired extends RuntimeException {}
    static int read(Game g,int w,int p){return w==4?g.rw(p):g.rh(p);}
    static void write(Game g,int w,int p,int v){if(w==4)g.ww(p,v);else g.wh(p,v);}
    public static void main(String[] args) throws IOException {
        if(!Program.NO_CARTRIDGE)throw new AssertionError("expected detached program");
        int p=Integer.parseUnsignedInt(args[0],16);
        try(BufferedReader rows=new BufferedReader(new FileReader(args[1]))) {
            for(String line;(line=rows.readLine())!=null;){
                String[] s=line.split(" ");
                int[] v=new int[s.length];
                for(int i=0;i<s.length;i++)v[i]=Integer.parseUnsignedInt(s[i],i<7?10:16);
                Game g=new Game(new byte[0]);
                int t=v[0],ch=v[1],w=v[2],mode=v[3],in=v[4],dec=v[5],timing=v[6],start=v[7],base=v[8],reg=0x040000b0+ch*12;
                if(g.rom.length!=0)throw new AssertionError("ROM still attached");
                int widthMask=w==4?-1:0xffff;
                g.wh(0x04000000,0x80|mode);
                g.wh(0x04000202,0x0f00);
                for(int i=0;i<4;i++){
                    write(g,w,v[9+i],0x56a00010+i*0x113d1);
                    write(g,w,base+w*i,0x97e00001+i*0x217c7);
                }
                int edge=start+(dec!=0?3*w:0),ctl=0xc000|(timing<<12)|(w==4?0x400:0)|(dec!=0?(in!=0?0x20:0x80):0);
                store(g,p+8*t,t,reg,in!=0?base:edge);
                store(g,p+8*t,t,reg+4,in!=0?edge:base);
                store(g,p+8*t,t,reg+8,4|(ctl<<16));
                if(timing!=0){
                    int mask=1<<(8+ch);
                    if((g.rh(reg+10)&0x8000)==0||(g.rh(0x04000202)&mask)!=0)
                        throw new AssertionError("blanking ran during arming: "+line);
                    for(int i=0;i<4;i++)if(read(g,w,v[9+i])!=((0x56a00010+i*0x113d1)&widthMask)||
                            read(g,w,base+w*i)!=((0x97e00001+i*0x217c7)&widthMask))
                        throw new AssertionError("blanking mutated memory during arming: "+line);
                    // Sleep as guest code until this channel's IRQ; keep
                    // IME off, so only the wakeup, not a handler, is modeled.
                    g.wh(0x04000200,mask);
                    g.R[15]=0x080000c0;g.CPSR=0xa00000df;
                    final String scenario=line;
                    g.blockObserver=key->{
                        int stat=g.rh(0x04000004),row=g.rh(0x04000006);
                        if((g.rh(reg+10)&0x8000)==0){
                            if(timing==1?((stat&1)==0||row!=160):((stat&2)==0||row!=0))
                                throw new AssertionError("wrong trigger phase: "+scenario);
                            throw new Fired();
                        }
                    };
                    try{g.stepLogicFrame(16000);throw new AssertionError("missing blanking transfer: "+line);}
                    catch(Fired done){g.blockObserver=null;}
                }
                for(int i=0;i<4;i++)System.out.printf("%08x ",read(g,w,v[9+i]));
                for(int i=0;i<4;i++)System.out.printf("%08x ",read(g,w,base+w*i));
                System.out.printf("%04x %04x%n",g.rh(reg+10),g.rh(0x04000202)&0x0f00);
            }
        }
    }
}
`;
function fixtures(layout){
    const rows=[],expected=[];
    for(let thumb=0;thumb<2;thumb++)for(let ch=0;ch<4;ch++)for(let mode=0;mode<6;mode++)
    for(const w of [2,4])for(const center of [0x18000,0x1c000])for(let into=0;into<2;into++)
    for(let backward=0;backward<2;backward++)for(let timing=0;timing<3;timing++){
        const offset=center-2*w, aliases=Array.from({length:4},(_,i)=>offset+w*i),
            canon=aliases.map(p=>0x06000000+(p>=0x18000?p-0x8000:p)),
            base=layout?0x03002200:0x02003100, addr=0x06000000+layout*0x60000+offset;
        rows.push([thumb,ch,w,mode,into,backward,timing,hex(addr),hex(base),...canon.map(p=>hex(p))].join(" "));
        const mask=w===4?-1:0xffff,
            video=aliases.map((_,i)=>(0x56a00010+i*0x113d1)&mask),
            ram=aliases.map((_,i)=>(0x97e00001+i*0x217c7)&mask);
        for(let i=0;i<4;i++){
            const pos=backward?3-i:i, p=aliases[pos], hole=mode>=3&&p>=0x18000&&p<0x1c000;
            if(into){if(!hole)video[pos]=ram[i];}else ram[i]=hole?0:video[pos];
        }
        const ctl=0x4000|(timing<<12)|(w===4?0x400:0)|(backward?(into?0x20:0x80):0);
        expected.push([...video.map(n=>hex(n)),...ram.map(n=>hex(n)),hex(ctl,4),hex(1<<(8+ch),4)].join(" "));
    }
    return {rows,expected};
}
function verify(actual,y,rows,label){
    const lines=actual.split("\n");assert.equal(lines.length,y.length);
    for(let i=0;i<y.length;i++)assert.equal(lines[i],y[i],`${label}: ${rows[i]}`);
}
try{
    const check=path.join(tmp,"DmaVramModeAliasProbe.java");fs.writeFileSync(check,probe);
    for(const [layout,off] of [0x180,0x434].entries()){
        const cart=path.join(tmp,"synth.gba"),profile=path.join(tmp,"profile.json"),gen=path.join(tmp,"gen"+off),
            classes=path.join(tmp,"classes"+off),matrix=path.join(tmp,"rows"+layout),rom=Buffer.alloc(0x4000,255),
            {rows,expected}=fixtures(layout), p=0x08000000+off;
        rom.writeUInt32LE(0xea00002e,0);rom[0xb2]=0x96;rom.writeUInt32LE(0xef020000,0xc0);rom.writeUInt32LE(0xeafffffe,0xc4);
        rom.writeUInt32LE(0xe5801000,off);rom.writeUInt32LE(0xeafffffe,off+4);
        rom.writeUInt16LE(0x6001,off+8);rom.writeUInt16LE(0xe7fe,off+10);
        fs.writeFileSync(cart,rom);fs.writeFileSync(matrix,rows.join("\n")+"\n");
        fs.writeFileSync(profile,JSON.stringify({seeds:[p,p+9],relocations:[],observed:[]}));
        if(oracle)verify(run(oracle,[cart,p.toString(16),matrix]),expected,rows,"mGBA "+off);
        run(process.execPath,["tools/recompiler.js",cart,"24","--profile",profile,"--java-dir",gen,"--no-cartridge"]);
        fs.unlinkSync(cart);fs.mkdirSync(classes);
        run(java,["-Xmx300m","-XX:ActiveProcessorCount=2","-m","jdk.compiler/com.sun.tools.javac.Main","-source","8","-target","8",
            "-d",classes,...src(gen),...src(path.join(root,"java/src/com/gba2apk/game")),check]);
        verify(run(java,["-Xmx96m","-cp",classes,"com.gba2apk.game.DmaVramModeAliasProbe",p.toString(16),matrix]),expected,rows,"JVM "+off);
    }
    console.log("4608 detached DMA crossings: 1536 each immediate, HBlank, VBlank"+(oracle?", 4608 exact mGBA comparisons":""));
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
