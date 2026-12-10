"use strict";
// Real translated ARM/Thumb BIOS SWI 0x13 with a resident two-leaf tree.
// Locked compiler-owned veneers aren't physical BIOS/mGBA memory states.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
    path=require("node:path"),{spawnSync}=require("node:child_process");
const root=path.resolve(__dirname,"../.."),java=process.env.JAVA_HOME?
    path.join(process.env.JAVA_HOME,"bin/java"):"java";
function run(cmd,args){
    const flags=cmd===java?["-XX:-UsePerfData",...args]:args;
    const r=spawnSync(cmd,flags,{cwd:root,timeout:45000,encoding:"utf8"});
    if(r.error)throw r.error;
    assert.equal(r.status,0,r.stdout+r.stderr);return r.stdout.trim();
}
const sources=dir=>fs.readdirSync(dir).filter(n=>n.endsWith(".java")).map(n=>path.join(dir,n));
const fixture=Buffer.alloc(0x300,255),armKey=0x080000c0,thumbKey=0x08000201;
fixture[0xb2]=0x96;fixture.writeUInt32LE(0xea00002e,0);
[0xef130000,0xe3a07079,0xef030000,0xeafffffe].forEach((w,i)=>fixture.writeUInt32LE(w,0xc0+4*i));
[0xdf13,0x2779,0xdf03,0xe7fe].forEach((w,i)=>fixture.writeUInt16LE(w,0x200+2*i));
const probe=`
package com.gba2apk.game;
import java.util.Arrays;
final class HuffDestination {
    static final int FROM=0x02001340, TO=0x03002100, ARM=${armKey}, THUMB=${thumbKey}, SPAN=8;
    static final int[] CASES={-16,-4,0,4,8,16};
    static final int[] BYTE={0xa9,0x17,0xa9,0xa9,0x17,0x17,0xa9,0x17},
        NIBBLE={0x3e,0xee,0x33,0x3e,0xe3,0x3e,0xee,0xe3};
    static void check(boolean ok,String why){if(!ok)throw new AssertionError(why);}
    static void test(int bits,boolean thumb,int offset) {
        boolean conflict=offset<SPAN&&offset+16>0;
        int lock=TO+offset,key=thumb?THUMB:ARM;
        String label=(thumb?"Thumb ":"ARM ")+bits+"-bit CRT offset="+offset;
        Game g=new Game(new byte[0]);
        for(int i=-20;i<36;i+=4)g.ww(TO+i,0x5eb73219+i);
        g.ww(FROM,(SPAN<<8)|0x20|bits);
        // Root with two leaf children. The 16-bit sequence is b26d, MSB-first.
        g.ww(FROM+4,bits==8?0xa917c001:0x0e03c001);
        g.ww(FROM+8,bits==8?0xb2000000:0xb26d0000);
        g.R[0]=0x080002c0;g.R[1]=lock;g.R[2]=0x84000004;
        g.installTypedCrtForwarders(g.R[0],g.R[1],g.R[2],new int[]{THUMB});
        byte[] expected=g.iwram.clone();
        if(!conflict){
            int[] bytes=bits==8?BYTE:NIBBLE;
            for(int i=0;i<SPAN;i++)expected[(TO&0x7fff)+i]=(byte)bytes[i];
        }
        g.R[0]=FROM;g.R[1]=TO;g.R[2]=0x516e;g.R[7]=0;g.R[15]=key&~1;
        g.CPSR=0xdf|(thumb?32:0);
        try {
            g.stepLogicFrame(128);
            check(!conflict,label+" allowed write into locked veneer");
        }catch(IllegalStateException ex){
            if(!conflict)throw ex;
            check(ex.getMessage().contains("reescritura de puente CRT traducido"),label+" original error reason");
        }
        check(Arrays.equals(g.iwram,expected),label+" changed an unexpected byte");
        check(g.R[0]==(conflict?FROM:FROM+12)&&g.R[1]==(conflict?TO:TO+SPAN)&&
            g.R[2]==0x516e&&g.R[7]==(conflict?0:0x79),label+" pointers, canary or continuation");
        g.requireTypedCrtCode(lock,12);
    }
    public static void main(String[] args) {
        check(Program.NO_CARTRIDGE,"must be detached");
        for(int bits:new int[]{4,8})for(boolean thumb:new boolean[]{false,true})
            for(int offset:CASES)test(bits,thumb,offset);
        System.out.println("PASS 12 exact Huffman adjacency/disjoint outputs and 12 atomic locked-destination refusals");
    }
}
`;
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"bios-huffman-destination-"));
try{
    const cart=path.join(tmp,"guest.gba"),gen=path.join(tmp,"gen"),classes=path.join(tmp,"classes"),
        profile=path.join(tmp,"profile.json"),file=path.join(tmp,"HuffDestination.java");
    fs.writeFileSync(cart,fixture);fs.writeFileSync(file,probe);
    fs.writeFileSync(profile,JSON.stringify({seeds:[thumbKey],relocations:[]}));
    run(process.execPath,["tools/recompiler.js",cart,"48","--profile",profile,"--java-dir",gen,"--no-cartridge"]);
    fs.unlinkSync(cart);
    run(java,["-Xmx300m","-XX:ActiveProcessorCount=1","-m","jdk.compiler/com.sun.tools.javac.Main",
        "-source","8","-target","8","-d",classes,...sources(gen),...sources(path.join(root,"java/src/com/gba2apk/game")),file]);
    console.log(run(java,["-Xmx96m","-cp",classes,"com.gba2apk.game.HuffDestination"]));
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
