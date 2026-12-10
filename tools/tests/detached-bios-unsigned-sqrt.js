"use strict";
// This is mathematical unsigned floor-root parity at the emitted GBA
// SWI ABI, not a physical BIOS or cycle-count oracle.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {spawnSync}=require("node:child_process");
const root=path.resolve(__dirname,"../.."),tmp=fs.mkdtempSync(path.join(os.tmpdir(),"bios-sqrt-"));
const java=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin/java"):"java";
const sources=d=>fs.readdirSync(d).filter(x=>x.endsWith(".java")).map(x=>path.join(d,x));
function run(file,args,expect=true){
    const r=spawnSync(file,args,{cwd:tmp,encoding:"utf8",timeout:75000,maxBuffer:1024*1024});
    if(r.error)throw r.error;
    if(expect)assert.equal(r.status,0,r.stdout+r.stderr);
    return r;
}
function test(index, mutant) {
    const romBase=0x08000000, arm=0x140+index*0x30, thumb=0x214+index*0x42;
    const cart=Buffer.alloc(0x380), w=(p,v)=>cart.writeUInt32LE(v>>>0,p), h=(p,v)=>cart.writeUInt16LE(v,p);
    w(0,0xea00002e);cart[0xb2]=0x96;w(0xc0,0xeafffffe);
    w(arm,mutant?0xef060000:0xef080000);w(arm+4,0xe3a04037);w(arm+8,0xe12fff1e);
    h(thumb,0xdf08);h(thumb+2,0x462c);h(thumb+4,0x4770);
    const d=fs.mkdtempSync(path.join(tmp,"route-")), rom=path.join(d,"synthetic.gba"),
        profile=path.join(d,"profile.json"),gen=path.join(d,"gen"),classes=path.join(d,"classes"),j=path.join(d,"SqrtProbe.java");
    fs.writeFileSync(rom,cart);
    fs.writeFileSync(profile,JSON.stringify({seeds:[romBase+arm,romBase+thumb+1],relocations:[]}));
    run(process.execPath,[path.join(root,"tools/recompiler.js"),rom,"80","--java-dir",gen,"--profile",profile,"--no-cartridge"]);
    fs.unlinkSync(rom);
    fs.writeFileSync(j,`package com.gba2apk.game;
final class SqrtProbe {
    static int count;
    static void check(Game g,boolean thumb,int n,long value) {
        int pc=thumb?${romBase+thumb}:${romBase+arm}, key=thumb?pc|1:pc, back=0x080000c0;
        int psr=0x8000001f|(thumb?32:0)|((n&7)<<28);
        g.R[0]=(int)value;g.R[1]=0x613ea5b9;g.R[3]=0x55aa942c;g.R[4]=0;g.R[5]=0x3a;
        g.R[14]=back|(thumb?1:0);g.R[15]=pc;g.CPSR=psr;
        for(int blocks=0;g.R[15]!=back&&blocks<6;blocks++) {
            if(Program.run(g,key)==0)throw new AssertionError("unemitted");
            key=(g.R[15]&~1)|((g.CPSR&32)!=0?1:0);
        }
        long r=Integer.toUnsignedLong(g.R[0]);
        if(r>65535||r*r>value||(r+1)*(r+1)<=value)throw new AssertionError("unsigned floor root");
        if(g.R[15]!=back||g.CPSR!=psr||g.R[1]!=0x613ea5b9||g.R[3]!=0x55aa942c||g.R[4]!=(thumb?0x3a:0x37))
            throw new AssertionError("SWI result route or clobber");
        count++;
    }
    public static void main(String[] a) {
        if(!Program.NO_CARTRIDGE)throw new AssertionError("not detached");
        for(boolean thumb:new boolean[]{false,true}) {
            Game g=new Game(new byte[0]);
            for(int n=0;n<=65535;n++) {
                long square=(long)n*n;
                if(n>0)check(g,thumb,n,square-1);
                check(g,thumb,n,square);
                check(g,thumb,n,square+1);
            }
            check(g,thumb,7,0x80000000L);check(g,thumb,7,0xffffffffL);
        }
        System.out.println("PASS "+count+" emitted ARM/Thumb unsigned square-root cases");
    }
}`);
    run(java,["-XX:-UsePerfData","-m","jdk.compiler/com.sun.tools.javac.Main","-source","8","-target","8","-d",classes,
        ...sources(gen),...sources(path.join(root,"java/src/com/gba2apk/game")),j]);
    const r=run(java,["-XX:-UsePerfData","-cp",classes,"com.gba2apk.game.SqrtProbe"],!mutant);
    if(mutant){assert.notEqual(r.status,0);assert.match(r.stderr,/unsigned floor root|SWI result route or clobber/);}
    else process.stdout.write(r.stdout);
}
try{test(0,false);test(1,false);test(1,true);console.log("PASS wrong SWI mutation control");}
finally{fs.rmSync(tmp,{recursive:true,force:true});}
