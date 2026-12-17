"use strict";
// Independent RGB555 WININ/WINOUT layer/effect and priority table. A live CPU store before the drawing
// cutoff affects this row; a store in HBlank first affects its successor.
// Paired 32-bit stores must replace both independent mask registers at that cutoff.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
    path=require("node:path"),{execFileSync}=require("node:child_process");
const root=path.resolve(__dirname,"../.."),tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-window-mask-phase-")),
    oracle=process.argv[2]&&path.resolve(process.argv[2]),java=process.env.JAVA_HOME?
        path.join(process.env.JAVA_HOME,"bin/java"):"java";
if(!oracle||process.argv.length!==3)throw new Error("usage: node detached-window-mask-cpu-phase.js oracle");
const run=(bin,args)=>execFileSync(bin,args,{cwd:root,timeout:80000,encoding:"utf8",maxBuffer:8*1024*1024}).trim();
const src=d=>fs.readdirSync(d).filter(n=>n.endsWith(".java")).map(n=>path.join(d,n));
const probe=`
package com.gba2apk.game;
import java.nio.file.*;
public final class WindowMaskCpuPhaseProbe {
    private static final int IO=0x04000000, VRAM=0x06000000;
    public static void main(String[] args) throws Exception {
        if(!Program.NO_CARTRIDGE)throw new AssertionError("not detached");
        int p=Integer.parseUnsignedInt(args[0],16);
        for(String row:Files.readAllLines(Paths.get(args[1]))){
            String[] a=row.split(" ");
            int thumb=Integer.parseInt(a[0]),phase=Integer.parseInt(a[1]),cut=Integer.parseInt(a[2]);
            int reg=Integer.parseInt(a[3]),addr=IO+(reg&255);
            boolean pair=(reg&256)!=0;
            int old=Integer.parseUnsignedInt(a[4]),next=Integer.parseUnsignedInt(a[5]);
            Game g=new Game(new byte[0]);
            if(g.rom.length!=0)throw new AssertionError("cartridge payload");
            g.wh(IO,0x6403);g.wh(IO+0x20,256);g.wh(IO+0x26,256);
            for(int i=0;i<240*160;i++)g.wh(VRAM+2*i,(i&1)==0?0x103f:0x7fa4);
            g.wh(0x05000000,0x2d2d); // distinct backdrop when BG2 is gated
            g.wh(IO+0x40,0x1e82);g.wh(IO+0x42,0x55be);
            g.wh(IO+0x44,0x00a0);g.wh(IO+0x46,0x00a0);
            g.wh(IO+0x48,4);g.wh(IO+0x4a,4);g.wh(IO+0x50,0x0084);
            g.wh(IO+0x54,16);      // saturated brightness, no rounding ambiguity
            if(pair)g.ww(addr,old);else g.wh(addr,old);
            final boolean[] written={false};
            g.blockObserver=key->{
                if(written[0]||g.rh(IO+6)!=cut||((g.rh(IO+4)>>>1)&1)!=phase)return;
                written[0]=true;
                int saved=g.R[15],state=g.CPSR,site=p+8*thumb+(pair?16:0);
                g.CPSR=0xa00000df|(thumb==1?32:0);g.R[15]=site;
                g.R[0]=addr;g.R[1]=next;
                if(Program.run(g,site|thumb)<=0)throw new AssertionError("missing emitted store");
                g.R[15]=saved;g.CPSR=state;
            };
            g.stepFrame(20000);
            if(!written[0])throw new AssertionError("not written "+row);
            if(pair&&g.rw(addr)!=(next&0x3f3f3f3f))throw new AssertionError("paired readback "+row);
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
// Each row has three stripes by geometry: WIN0 wins overlapping WIN1.
const rgb=p=>[p&31,(p>>>5)&31,p>>>10].map(n=>n.toString(32)).join("");
const color=(tag,x)=>tag==="bright"?0x7fff:tag==="back"?0x2d2d:x&1?0x7fa4:0x103f;
const line=tags=>Array.from({length:240},(_,x)=>rgb(color(tags[x>=30&&x<130?0:x>=130&&x<190?1:2],x))).join("");
const I="image",B="bright",D="back";
// Hand-labeled readback: layer enable bit 2, brighten permission bit 5.
const transitions=[
    [37,0x48,0x0004,[I,D,I],0x0024,[B,D,I]], // only WIN0 brightness changes
    [55,0x48,0x0024,[B,D,I],0x2424,[B,B,I]], // WIN1 chooses BG2 plus effect
    [73,0x48,0x2404,[I,B,I],0x2420,[D,B,I]], // effect alone cannot resurrect hidden BG2
    [97,0x4a,0x0004,[I,D,I],0x0024,[I,D,B]], // outside only
    [119,0x4a,0x0024,[I,D,B],0x2400,[I,D,D]], // OBJ window byte does not leak outside
    [141,0x48,0x0420,[D,I,I],0x0404,[I,I,I]], // overlap must stay owned by WIN0 even if hidden
];
// The high half is WINOUT; its OBJ-window lane cannot leak into outside.
// Reserved high bits are intentionally set in the first word.
const paired=[
    [37,0x148,0x00040004,[I,D,I],0xffe0e4e0,[D,B,D]],
    [61,0x148,0x24000424,[B,I,D],0x00242404,[I,B,B]],
    [83,0x148,0x04002424,[B,B,D],0x24240004,[I,D,B]],
    [106,0x148,0x00240400,[D,I,B],0x00040424,[B,I,I]],
    [131,0x148,0x24040024,[B,D,I],0x04242400,[D,B,B]],
    [150,0x148,0x24240400,[D,I,B],0x00000404,[I,I,D]]
];
function fixtures(){
    const rows=[],expected=[];let droppedUpper=0,droppedLower=0;
    for(let thumb=0;thumb<2;thumb++)for(let blank=0;blank<2;blank++)
    for(const [cut,reg,old,first,next,last] of [...transitions,...paired]){
        rows.push([thumb,blank,cut,reg,old,next].join(" "));
        expected.push(line(first).repeat(cut+blank)+line(last).repeat(160-cut-blank));
        if(reg&256){
            // Independent visible consequences of treating STR as a halfword.
            droppedUpper+=line([last[0],last[1],first[2]])!==line(last);
            droppedLower+=line([first[0],first[1],last[2]])!==line(last);
        }
    }
    assert.equal(droppedUpper,24);assert.equal(droppedLower,24);
    return {rows,expected};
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
    assert.equal(mismatches.length,0,label+" "+JSON.stringify(mismatches));
}
try{
    const file=path.join(tmp,"WindowMaskCpuPhaseProbe.java");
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
        rom.writeUInt32LE(0xe5801000,off+16);rom.writeUInt32LE(0xeafffffe,off+20);
        rom.writeUInt16LE(0x6001,off+24);rom.writeUInt16LE(0xe7fe,off+26);
        fs.writeFileSync(cart,rom);
        fs.writeFileSync(profile,JSON.stringify({seeds:[p,p+9,p+16,p+25],relocations:[],observed:[]}));
        check(run(oracle,[cart,p.toString(16),matrix]),rows,expected,"stock mGBA "+off);
        run(process.execPath,["tools/recompiler.js",cart,"64","--profile",profile,"--java-dir",gen,"--no-cartridge","--audit",path.join(tmp,"audit"+off+".json")]);
        const audit=JSON.parse(fs.readFileSync(path.join(tmp,"audit"+off+".json"),"utf8"));
        assert.equal(audit.findings.missingStaticEdges,0);
        assert.equal(audit.findings.unloweredSites,0);
        assert.equal(audit.budgetReached,false);
        fs.unlinkSync(cart);fs.mkdirSync(classes);
        run(java,["-Xmx300m","-XX:ActiveProcessorCount=2","-m","jdk.compiler/com.sun.tools.javac.Main","-source","8","-target","8",
            "-d",classes,...src(gen),...src(path.join(root,"java/src/com/gba2apk/game")),file]);
        check(run(java,["-Xmx96m","-cp",classes,"com.gba2apk.game.WindowMaskCpuPhaseProbe",p.toString(16),matrix]),rows,expected,"detached JVM "+off);
    }
    console.log("APKC_GBA_WINDOW_MASK_CPU_SCANLINE_PHASE_OK 96 cases (48 paired-word cases) 3686400 exact pixels per runtime");
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
