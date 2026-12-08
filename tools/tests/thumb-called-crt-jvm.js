"use strict";
// Independent original-byte fixtures; use real BL/BX LR and stock CLI.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
    path=require("node:path"),{spawnSync}=require("node:child_process");
const root=process.env.GBA_CALLED_TEST_ROOT||path.resolve(__dirname,"../..");
const B=0x08000000;
const specs=[
    {main:0x202,loop:0x192,pool:0x280,data:0x438,src:1,dst:2,end:3,count:4,lane:0,dest:0x02001340},
    {main:0x172,loop:0x31c,pool:0x220,data:0x520,src:5,dst:3,end:2,count:1,lane:4,dest:0x03001298}
];
function fixture(s,wram){
    const {main:m,loop:p,pool,data,src,dst,end,count,lane,dest}=s,N=20,
        rom=Buffer.alloc(0x700,0xff), source=wram?0x02006470:B+data, zeroSrc=wram?0x02006670:B+data+0x40,
        zeroDst=dest+0x100, bytes=Array.from({length:N},(_,i)=>(s.loop+17+73*i)&255);
    const h=(q,v)=>rom.writeUInt16LE(v,q),w=(q,v)=>rom.writeUInt32LE(v>>>0,q);
    w(0,0xea00002e); w(0xc0,0xe59f7000); w(0xc4,0xe12fff17); w(0xc8,B+m+1);
    rom[0xb2]=0x96;
    rom.set(bytes,data);
    function loads(pos,i,values){
        for(const [j,r] of [src,dst,end].entries()){
            const q=pos+2*j,l=pool+4*(i+j),d=l-((q+4)&~3);
            assert.ok(d>=0&&d%4===0&&d<=1020);
            h(q,0x4800+(r<<8)+(d>>>2));w(l,values[j]);
        }
        const call=pos+6,d=p-call-4;
        h(call,0xf000+((d>>12)&2047));h(call+2,0xf800+((d>>1)&2047));
        return call+4;
    }
    const afterZero=loads(m,0,[zeroSrc,zeroDst,zeroDst]), afterCopy=loads(m+12,3,[source,dest,dest+N]);
    h(afterZero,0x2734); // reached only via the empty copy's real return
    h(afterCopy,0x265d);h(afterCopy+2,0xe7fe);
    [0x1a00+(dst<<6)+(end<<3)+count,0x2003+(lane<<8),
        0x1800+(lane<<6)+(count<<3)+count,0x4380+(lane<<3)+count,0xd003,
        0xc800+(src<<8)+(1<<lane),0xc000+(dst<<8)+(1<<lane),
        0x3804+(count<<8),0xd1fb,0x4770].forEach((op,i)=>h(p+2*i,op));
    return {rom,source,bytes,zeroDst,afterZero,afterCopy};
}
function run(bin,args){
    const r=spawnSync(bin,args,{cwd:root,encoding:"utf8",maxBuffer:8*1024*1024});
    if(r.error)throw r.error;
    assert.equal(r.status,0,r.stdout+r.stderr);
}
function sources(dir){return fs.readdirSync(dir).filter(n=>n.endsWith(".java")).map(n=>path.join(dir,n));}
function live(s,mode,temp){
    const wram=mode==="detached-wram",detached=mode!=="cart",denied=mode==="detached-cart";
    const f=fixture(s,wram),out=fs.mkdtempSync(path.join(temp,"run-")),gen=path.join(out,"gen"),
        classes=path.join(out,"classes"),cart=path.join(out,"input.gba"),probe=path.join(out,"CalledCopyProbe.java");
    fs.mkdirSync(classes);fs.writeFileSync(cart,f.rom);
    run(process.execPath,["tools/recompiler.js",cart,"256","--profile","tools/profile-empty.json",
        "--java-dir",gen,...(detached?["--no-cartridge"]:[])]);
    if(detached)fs.unlinkSync(cart);
    fs.writeFileSync(probe,`
package com.gba2apk.game;
import java.nio.file.*;
final class CalledCopyProbe {
    static void eq(int got,int want,String label){
        if(got!=want)throw new AssertionError(label+": "+Integer.toHexString(got)+" != "+Integer.toHexString(want));
    }
    public static void main(String[] a)throws Exception{
        if(Program.NO_CARTRIDGE!=${detached})throw new AssertionError("cartridge policy");
        Game g=new Game(${detached?'new byte[0]':'Files.readAllBytes(Paths.get(a[0]))'});
        int src=${f.source},dst=${s.dest},zero=${f.zeroDst};
        int[] expected={${f.bytes.join(",")}};
        if(${wram})for(int i=0;i<expected.length;i++)g.wb(src+i,expected[i]);
        for(int i=-1;i<=expected.length;i++) g.wb(dst+i,0xa4);
        for(int i=-1;i<=4;i++)g.wb(zero+i,0x6b);
        boolean refused=false;
        try{g.stepLogicFrame(700000);}
        catch(IllegalStateException e){
            if(!${denied}||!e.getMessage().startsWith("lectura de cartucho no traducida: 0x"+Integer.toHexString(src)+" "))throw e;
            refused=true;
        }
        if(refused!=${denied})throw new AssertionError("wrong refusal state");
        eq(g.R[7],0x34,"empty call returned to first marker");
        for(int i=-1;i<=4;i++)eq(g.rb(zero+i),0x6b,"empty copy wrote memory");
        eq(g.rb(dst-1),0xa4,"left guard");eq(g.rb(dst+expected.length),0xa4,"right guard");
        for(int i=0;i<expected.length;i++)eq(g.rb(dst+i),refused?0xa4:expected[i],"destination");
        eq(g.R[6],refused?0:0x5d,"positive call continuation marker");
        eq(g.R[14],${(B+f.afterCopy)|1},"original tagged return");
        if(!refused){
            eq(g.R[${s.src}],src+expected.length,"source writeback");
            eq(g.R[${s.dst}],dst+expected.length,"destination writeback");
            eq(g.R[${s.count}],0,"loop counter");
        }
    }
}`);
    const java=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin/java"):"java";
    run(java,["-Xmx260m","-XX:ActiveProcessorCount=1","-m","jdk.compiler/com.sun.tools.javac.Main",
        "-source","8","-target","8","-d",classes,...sources(gen),...sources(path.join(root,"java/src/com/gba2apk/game")),probe]);
    run(java,["-Xmx128m","-cp",classes,"com.gba2apk.game.CalledCopyProbe",cart]);
}
if(require.main===module){
    const temp=fs.mkdtempSync(path.join(os.tmpdir(),"thumb-called-crt-"));
    try{
        for(const s of specs)for(const mode of ["cart","detached-wram","detached-cart"])live(s,mode,temp);
        console.log("Called Thumb CRT: two relocated BL/BX LR corridors, four exact copies and two stock detached refusals after empty return");
    }finally{fs.rmSync(temp,{recursive:true,force:true});}
}
module.exports={fixture,specs};
