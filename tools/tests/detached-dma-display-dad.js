"use strict";
// Display-synchronized DMA3, across four noncontended line edges.
// Rewriting DAD while enabled changes only the destination reloaded after
// the next burst. Fixed destination is a negative control.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
    path=require("node:path"),{execFileSync}=require("node:child_process");
const root=path.resolve(__dirname,"../.."),tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-dma-display-dad-")),
    oracle=process.argv[2]&&path.resolve(process.argv[2]),java=process.env.JAVA_HOME?
        path.join(process.env.JAVA_HOME,"bin/java"):"java";
const run=(bin,args)=>execFileSync(bin,args,{cwd:root,timeout:90000,encoding:"utf8"}).trim();
const src=d=>fs.readdirSync(d).filter(n=>n.endsWith(".java")).map(n=>path.join(d,n));
const hex=(x,n=8)=>(x>>>0).toString(16).padStart(n,"0");
const probe=`
package com.gba2apk.game;
import java.io.*;
public final class DmaDisplayDadProbe {
    static final int IF=0x04000202,DISP=0x04000004,LINE=0x04000006;
    static class Observed extends RuntimeException {}
    static void store(Game g,int site,int thumb,int address,int value) {
        g.CPSR=0xa00000df|(thumb==1?32:0);g.R[15]=site;
        g.R[0]=address;g.R[1]=value;
        if(Program.run(g,site|thumb)<=0)throw new AssertionError("missing lowered store");
    }
    static int read(Game g,int w,int p){return w==4?g.rw(p):g.rh(p);}
    static void write(Game g,int w,int p,int v){if(w==4)g.ww(p,v);else g.wh(p,v);}
    static void next(Game g,int timing,int reg,int irq,boolean active,String label) {
        g.R[15]=0x080000c0;g.CPSR=0xa00000df;
        final int flag=timing==1?1:2;
        final boolean[] state={(g.rh(DISP)&flag)!=0,false};
        g.blockObserver=key->{
            int row=g.rh(LINE);
            boolean now=(g.rh(DISP)&flag)!=0;
            if(!state[0]&&now&&(timing==3?row>=2&&row<162:timing==1?row==160:row<160))state[1]=true;
            if(!state[1]&&(g.rh(IF)&irq)!=0)throw new AssertionError("DMA before edge "+label);
            if(state[1]){
                if(active&&(g.rh(IF)&irq)!=0)throw new Observed();
                if(!active&&!now){
                    if((g.rh(IF)&irq)!=0||(g.rh(reg+10)&0x8000)!=0)throw new AssertionError("cancel did not persist "+label);
                    throw new Observed();
                }
            }
            state[0]=now;
        };
        try{
            g.stepLogicFrame(20000);g.stepLogicFrame(20000);
            throw new AssertionError("missing blanking phase "+label);
        }catch(Observed done){g.blockObserver=null;}
    }
    public static void main(String[] args) throws IOException {
        if(!Program.NO_CARTRIDGE)throw new AssertionError("expected detached program");
        int p=Integer.parseUnsignedInt(args[0],16);
        try(BufferedReader rows=new BufferedReader(new FileReader(args[1]))) {
            for(String line;(line=rows.readLine())!=null;){
                String[] s=line.split(" ");
                int[] v=new int[s.length];
                for(int i=0;i<s.length;i++)v[i]=Integer.parseUnsignedInt(s[i],i<6?10:16);
                Game g=new Game(new byte[0]);
                if(g.rom.length!=0)throw new AssertionError("ROM still attached");
                int t=v[0],ch=v[1],w=v[2],mode=v[3],timing=v[4],change=v[5],start=v[6],base=v[7],newDst=v[8];
                int reg=0x040000b0+ch*12,irq=1<<(8+ch),site=p+8*t;
                g.wh(0x04000000,0x80|mode);
                for(int i=0;i<16;i++){
                    write(g,w,base+i*w,0x53110007+i*0x12bc1);
                    write(g,w,base+0x100+i*w,0xb61993c5+i*0x1191);
                }
                for(int i=0;i<4;i++){
                    write(g,w,v[9+i],0x83445181+i*0x3311);
                    write(g,w,newDst+w*i,0x76334312+i*0x1122);
                }
                int ctl=0xc200|(change==2?0x40:0x60)|(timing<<12)|(w==4?0x400:0);
                store(g,site,t,reg,base);store(g,site,t,reg+4,start);
                store(g,site,t,reg+8,4|(ctl<<16));
                for(int phase=0;phase<4;phase++){
                    if((change==1||change==2)&&phase==1)store(g,site,t,reg+4,newDst);
                    if(change==3&&phase==1)store(g,site,t,reg,base+0x100);
                    if(change==4&&(phase==1||phase==2)){
                        int count=phase==1?2:3;
                        // High reserved count bits are discarded on DMA0-2.
                        store(g,p+16+8*t,t,reg+8,count|(ch==3?0:0xc000));
                    }
                    boolean canceled=change==0&&phase==2;
                    if(canceled)store(g,site,t,reg+8,4|((ctl&0x7fff)<<16));
                    if(change==0&&phase==3){
                        store(g,site,t,reg,base+8*w);store(g,site,t,reg+4,newDst);
                        store(g,site,t,reg+8,4|(ctl<<16));
                    }
                    int control=canceled?ctl&0x7fff:ctl;
                    String label=line+" phase "+phase;
                    if(g.rh(reg+10)!=control||(g.rh(IF)&irq)!=0||g.rh(reg+8)!=0)
                        throw new AssertionError("invalid armed state "+label);
                    next(g,timing,reg,irq,!canceled,label);
                    for(int i=0;i<4;i++)System.out.printf("%08x ",read(g,w,v[9+i]));
                    for(int i=0;i<4;i++)System.out.printf("%08x ",read(g,w,newDst+w*i));
                    System.out.printf("%04x %04x%n",g.rh(reg+10),g.rh(IF)&irq);
                    g.wh(IF,irq);
                }
            }
        }
    }
}
`;
function fixtures(layout,stale=false){
    const rows=[],expected=[];
    for(let thumb=0;thumb<2;thumb++)for(const w of [2,4])for(const change of [1,2]){
        const ch=3,mode=0,timing=3,base=layout?0x03002200:0x02003100,
            addr=layout?0x02003d00:0x03003600,newDst=addr+0x20,
            aliases=Array.from({length:4},(_,i)=>addr+w*i),canon=aliases;
        rows.push([thumb,ch,w,mode,timing,change,hex(addr),hex(base),hex(newDst),...canon.map(a=>hex(a))].join(" "));
        const cut=aliases.map(()=>false),mask=w===4?-1:0xffff,
            video=aliases.map((_,i)=>(0x83445181+i*0x3311)&mask),
            rearm=aliases.map((_,i)=>(0x76334312+i*0x1122)&mask),
            source=i=>(0x53110007+i*0x12bc1)&mask,ctl=0xc200|(change===2?0x40:0x60)|(timing<<12)|(w===4?0x400:0);
        let cursor=0;
        for(let phase=0;phase<4;phase++){
            const count=change===4?[4,2,3,3][phase]:4;
            for(let i=0;i<4;i++){
                if(change===2){
                    if(i===0&&!cut[i])video[i]=source(3+4*phase);
                }else if(change>=3){
                    if(i<count&&!cut[i])video[i]=source(i+cursor);
                }else{
                    if((phase<2||stale)&&!cut[i])video[i]=source(i+4*phase);
                    if(!stale&&(change===0?phase===3:phase>=2))rearm[i]=source(i+(change===0?8:4*phase));
                }
            }
            cursor+=count;
            expected.push([...video.map(x=>hex(x)),...rearm.map(x=>hex(x)),
                hex(change===0&&phase===2?ctl&0x7fff:ctl,4),hex(change===0&&phase===2?0:1<<(8+ch),4)].join(" "));
        }
    }
    return {rows,expected};
}
function verify(actual,y,rows,label){
    const lines=actual.split("\n");assert.equal(lines.length,y.length);
    for(let i=0;i<y.length;i++)assert.equal(lines[i],y[i],`${label}: ${rows[i>>2]} phase=${i&3}`);
}
try{
    const check=path.join(tmp,"DmaDisplayDadProbe.java");fs.writeFileSync(check,probe);
    for(const [layout,off] of [0x180,0x434].entries()){
        const cart=path.join(tmp,"synth.gba"),profile=path.join(tmp,"profile.json"),gen=path.join(tmp,"gen"+off),
            classes=path.join(tmp,"classes"+off),matrix=path.join(tmp,"rows"+layout),rom=Buffer.alloc(0x4000,255),
            {rows,expected}=fixtures(layout),p=0x08000000+off;
        rom.writeUInt32LE(0xea00002e,0);rom[0xb2]=0x96;
        for(let n=0;n<31;n++)rom.writeUInt32LE(0xe1a08008,0xc0+n*4);
        rom.writeUInt32LE(0xeaffffdf,0xc0+31*4);
        rom.writeUInt32LE(0xe5801000,off);rom.writeUInt32LE(0xeafffffe,off+4);
        rom.writeUInt16LE(0x6001,off+8);rom.writeUInt16LE(0xe7fe,off+10);
        rom.writeUInt32LE(0xe1c010b0,off+16);rom.writeUInt32LE(0xeafffffe,off+20);
        rom.writeUInt16LE(0x8001,off+24);rom.writeUInt16LE(0xe7fe,off+26);
        fs.writeFileSync(cart,rom);fs.writeFileSync(matrix,rows.join("\n")+"\n");
        fs.writeFileSync(profile,JSON.stringify({seeds:[p,p+9,p+16,p+25],relocations:[],observed:[]}));
        assert(oracle,"pass compiled dma-display-dad-mgba-oracle.c");
        verify(run(oracle,[cart,p.toString(16),matrix]),expected,rows,"mGBA "+off);
        run(process.execPath,["tools/recompiler.js",cart,"64","--profile",profile,"--java-dir",gen,"--no-cartridge","--audit",path.join(tmp,"audit"+off+".json")]);
        fs.unlinkSync(cart);fs.mkdirSync(classes);
        run(java,["-Xmx300m","-XX:ActiveProcessorCount=2","-m","jdk.compiler/com.sun.tools.javac.Main","-source","8","-target","8",
            "-d",classes,...src(gen),...src(path.join(root,"java/src/com/gba2apk/game")),check]);
        const output=run(java,["-Xmx96m","-cp",classes,"com.gba2apk.game.DmaDisplayDadProbe",p.toString(16),matrix]);
        if(process.env.DISPLAY_DAD_BASELINE){
            const legacy=fixtures(layout,true).expected;
            verify(output,legacy,rows,"JVM stale DAD");
            assert.equal(legacy.filter((x,i)=>x!==expected[i]).length,8);
        }else verify(output,expected,rows,"JVM "+off);
    }
    console.log(process.env.DISPLAY_DAD_BASELINE?
        "BASELINE uses stale DAD in 16 of 64 phases (stock and oracle agree)":
        "PASS 16 detached DMA3 Display Start scenarios, 64 phase receipts match stock mGBA");
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
