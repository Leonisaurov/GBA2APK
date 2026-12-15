"use strict";
// Independent per-format BLDY oracles, with separate BG2 and backdrop selection.
// A live CPU store before the drawing
// cutoff affects this row; a store in HBlank first affects its successor.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
    path=require("node:path"),{execFileSync}=require("node:child_process");
const root=path.resolve(__dirname,"../.."),tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-bldy-phase-")),
    oracle=process.argv[2]&&path.resolve(process.argv[2]),java=process.env.JAVA_HOME?
        path.join(process.env.JAVA_HOME,"bin/java"):"java";
if(!oracle||process.argv.length!==3)throw new Error("usage: node detached-bldy-cpu-phase.js oracle");
const run=(bin,args)=>execFileSync(bin,args,{cwd:root,timeout:80000,encoding:"utf8",maxBuffer:16*1024*1024}).trim();
const src=d=>fs.readdirSync(d).filter(n=>n.endsWith(".java")).map(n=>path.join(d,n));
const probe=`
package com.gba2apk.game;
import java.nio.file.*;
public final class BldyCpuPhaseProbe {
    private static final int IO=0x04000000, VRAM=0x06000000;
    public static void main(String[] args) throws Exception {
        if(!Program.NO_CARTRIDGE)throw new AssertionError("not detached");
        int addr=IO+0x54,p=Integer.parseUnsignedInt(args[0],16);
        for(String row:Files.readAllLines(Paths.get(args[1]))){
            String[] a=row.split(" ");
            int thumb=Integer.parseInt(a[0]),phase=Integer.parseInt(a[1]),cut=Integer.parseInt(a[2]);
            int old=Integer.parseInt(a[3]),next=Integer.parseInt(a[4]),ctrl=Integer.parseInt(a[5]),scene=Integer.parseInt(a[6]);
            Game g=new Game(new byte[0]);
            if(g.rom.length!=0)throw new AssertionError("cartridge payload");
            g.wh(IO,0x403);g.wh(IO+0x20,256);g.wh(IO+0x26,256);
            g.wh(IO+0x28,scene==0?0:256);
            for(int i=0;i<240*160;i++)g.wh(VRAM+2*i,scene==0?((i&1)==0?0x103f:0x7fa4):((i&1)==0?0x2010:0x4108));
            g.wh(0x05000000,0x5ad6); // distinct backdrop
            g.wh(IO+0x50,ctrl);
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
// The rightmost column lies outside BG2 due to its +1 pixel reference.
function pixel(source,raw,active,light,wide){
    const y=Math.min(raw&31,16);
    return [0,5,10].map((shift,component)=>{
        const c=source>>>shift&31;
        // Stock mGBA computes brightness in packed RGB888 lanes.
        const lane=wide?256**component:1;
        const n=wide?(c*8+Math.floor(c/4))*lane:c;
        const max=wide?255*lane:31;
        const out=!active?n:light?n+Math.floor((max-n)*y/16):n-Math.floor(n*y/16);
        return (wide?Math.floor(out/(8*lane)):out).toString(32);
    }).join("");
}
function line(raw,style,target,wide,scene){
    if(scene===0)return (pixel(0x103f,raw,true,style===2,wide)+pixel(0x7fa4,raw,true,style===2,wide)).repeat(120);
    const light=style===2, colors=[0x4108,0x2010].map(c=>pixel(c,raw,target&4,light,wide));
    return (colors[0]+colors[1]).repeat(119)+colors[0]+pixel(0x5ad6,raw,target&32,light,wide);
}
function fixtures(){
    const rows=[],expected=[],expanded=[];
    const add=(thumb,blank,style,target,cut,old,next,scene)=>{
        rows.push([thumb,blank,cut,old,next,style*64+target,scene].join(" "));
        const make=wide=>line(old,style,target,wide,scene).repeat(cut+blank)+line(next,style,target,wide,scene).repeat(160-cut-blank);
        expected.push(make(false));expanded.push(make(true));
    };
    for(let thumb=0;thumb<2;thumb++)for(let blank=0;blank<2;blank++)
    for(const style of [2,3]){
        for(const args of [[37,0,9],[97,9,17],[141,31,3]])add(thumb,blank,style,4,...args,0);
        for(const target of [0,4,32,36])
        for(const args of [[29,0,4],[73,12,0xff1f],[121,16,0xff00]])add(thumb,blank,style,target,...args,1);
    }
    return {rows,expected,expanded};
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
    assert.equal(mismatches.length,0,label+" "+JSON.stringify(mismatches.slice(0,12)));
}
try{
    const file=path.join(tmp,"BldyCpuPhaseProbe.java");
    fs.writeFileSync(file,probe);
    const {rows,expected,expanded}=fixtures();
    const crossFormat=expanded.filter((frame,i)=>frame!==expected[i]).length;
    assert(crossFormat>0);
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
        check(run(oracle,[cart,p.toString(16),matrix]),rows,expanded,"stock mGBA "+off);
        const audit=path.join(tmp,"audit"+off+".json");
        run(process.execPath,["tools/recompiler.js",cart,"64","--profile",profile,"--java-dir",gen,"--no-cartridge","--audit",audit]);
        const findings=JSON.parse(fs.readFileSync(audit,"utf8")).findings;
        for(const field of ["missingStaticEdges","unresolvedIndirect","externalDirectEdges","unloweredSites"])
            assert.equal(findings[field],0,field);
        fs.unlinkSync(cart);fs.mkdirSync(classes);
        run(java,["-Xmx300m","-XX:ActiveProcessorCount=2","-m","jdk.compiler/com.sun.tools.javac.Main","-source","8","-target","8",
            "-d",classes,...src(gen),...src(path.join(root,"java/src/com/gba2apk/game")),file]);
        check(run(java,["-Xmx96m","-cp",classes,"com.gba2apk.game.BldyCpuPhaseProbe",p.toString(16),matrix]),rows,expected,"detached JVM "+off);
    }
    console.log(`APKC_GBA_BLDY_CPU_SCANLINE_PHASE_OK ${2*rows.length} cases ${2*rows.length*38400} pixels per runtime (${2*crossFormat} cases distinguish RGB555 from RGB888 rounding)`);
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
