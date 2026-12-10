"use strict";
// Real translated ARM/Thumb BIOS resource SWIs with resident input.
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
const services=[0x10,0x11,0x12,0x14,0x15,0x16,0x18];
const fixture=Buffer.alloc(0x580,255);
fixture[0xb2]=0x96;fixture.writeUInt32LE(0xea00002e,0);
const seeds=[];
for(const [i,service] of services.entries()){
    const a=0xc0+16*i,t=0x300+8*i;
    [0xef000000|(service<<16),0xe3a07079,0xef030000,0xeafffffe]
        .forEach((w,j)=>fixture.writeUInt32LE(w>>>0,a+4*j));
    [0xdf00|service,0x2779,0xdf03,0xe7fe].forEach((w,j)=>fixture.writeUInt16LE(w,t+2*j));
    seeds.push(0x08000000+a,0x08000001+t);
}
const probe=`
package com.gba2apk.game;
import java.util.Arrays;
final class CodecDestination {
    static final int FROM=0x02001340, INFO=FROM+32, BASE=0x03002100;
    static final int[] CASES={-16,-4,0,4,8,16};
    static void check(boolean ok,String why){if(!ok)throw new AssertionError(why);}
    static void test(int service,int index,boolean thumb,int offset,int displacement) {
        int key=thumb?0x08000301+8*index:0x080000c0+16*index;
        int TO=BASE+displacement, lock=BASE+offset, param=0x516e, end=FROM, destEnd=TO;
        Game g=new Game(new byte[0]);
        for(int i=-20;i<36;i+=4)g.ww(BASE+i,0x5eb73219+i);
        int[] output;
        switch(service){
            case 0x10:
                g.wb(FROM,0xab);g.wb(FROM+1,0x31);g.ww(INFO,0x10040002);g.ww(INFO+4,0);
                param=INFO;end=FROM+2;destEnd=TO+8;
                output=new int[]{11,0,10,0,1,0,3,0};break;
            case 0x11:case 0x12:
                g.ww(FROM,0x710);g.wb(FROM+4,0);
                for(int j=0;j<7;j++)g.wb(FROM+5+j,1+j);
                if(service==0x11){end=FROM+12;destEnd=TO+7;}
                output=service==0x11?new int[]{1,2,3,4,5,6,7}:new int[]{1,2,3,4,5,6,7,0};break;
            case 0x14:case 0x15:
                g.ww(FROM,0x530);g.wb(FROM+4,0x82);g.wb(FROM+5,0xa5);
                if(service==0x14){end=FROM+6;destEnd=TO+8;}
                // 0x14 pads to a word; the halfword fallback rounds only to a pair.
                output=service==0x14?new int[]{165,165,165,165,165,0,0,0}:new int[]{165,165,165,165,165,0};break;
            case 0x16:
                g.ww(FROM,0x881);for(int j=0;j<8;j++)g.wb(FROM+4+j,j+1);
                end=FROM+12;destEnd=TO+8;output=new int[]{1,3,6,10,15,21,28,36};break;
            case 0x18:
                g.ww(FROM,0x882);for(int j=0;j<4;j++)g.wh(FROM+4+2*j,0x201+j);
                end=FROM+12;destEnd=TO+8;output=new int[]{1,2,3,4,6,6,10,8};break;
            default:throw new AssertionError();
        }
        // Exercise span edges, a late conflict, and a lock ending immediately
        // before output. All unaffected IWRAM, including the veneer, is checked.
        boolean conflict=offset-displacement<output.length&&offset+16>displacement;
        String label=(thumb?"Thumb ":"ARM ")+"SWI "+Integer.toHexString(service)+" offset="+offset+" displacement="+displacement;
        g.R[0]=0x080004c0;g.R[1]=lock;g.R[2]=0x84000004;
        g.installTypedCrtForwarders(g.R[0],g.R[1],g.R[2],new int[]{0x08000301});
        byte[] expected=g.iwram.clone();
        if(!conflict)for(int i=0;i<output.length;i++)expected[(TO&0x7fff)+i]=(byte)output[i];
        g.R[0]=FROM;g.R[1]=TO;g.R[2]=param;g.R[7]=0;g.R[15]=key&~1;
        g.CPSR=0xdf|(thumb?32:0);
        try {
            g.stepLogicFrame(128);
            check(!conflict,label+" allowed write into locked veneer");
        }catch(IllegalStateException ex){
            if(!conflict)throw ex;
            check(ex.getMessage().contains("reescritura de puente CRT traducido"),label+" original error reason");
        }
        check(Arrays.equals(g.iwram,expected),label+" changed an unexpected byte");
        check(g.R[0]==(conflict?FROM:end)&&g.R[1]==(conflict?TO:destEnd)&&
            g.R[2]==param&&g.R[7]==(conflict?0:0x79),label+" pointers, canary or continuation");
        g.requireTypedCrtCode(lock,12);
    }
    public static void main(String[] args) {
        check(Program.NO_CARTRIDGE,"must be detached");
        int[] ids={${services.join(",")}};
        for(int i=0;i<ids.length;i++)for(boolean thumb:new boolean[]{false,true})
            {
                for(int offset:CASES)test(ids[i],i,thumb,offset,0);
                // At BASE+3, the five payload bytes end exactly at the lock.
                // Only the three zero padding bytes would enter it.
                if(ids[i]==0x14)test(ids[i],i,thumb,8,3);
            }
        System.out.println("PASS 42 exact BIOS adjacency/disjoint outputs and 44 atomic locked-destination refusals");
    }
}
`;
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"bios-codec-destination-"));
try{
    const cart=path.join(tmp,"guest.gba"),gen=path.join(tmp,"gen"),classes=path.join(tmp,"classes"),
        profile=path.join(tmp,"profile.json"),file=path.join(tmp,"CodecDestination.java");
    fs.writeFileSync(cart,fixture);fs.writeFileSync(file,probe);
    fs.writeFileSync(profile,JSON.stringify({seeds,relocations:[]}));
    run(process.execPath,["tools/recompiler.js",cart,"160","--profile",profile,"--java-dir",gen,"--no-cartridge"]);
    fs.unlinkSync(cart);
    run(java,["-Xmx300m","-XX:ActiveProcessorCount=1","-m","jdk.compiler/com.sun.tools.javac.Main",
        "-source","8","-target","8","-d",classes,...sources(gen),...sources(path.join(root,"java/src/com/gba2apk/game")),file]);
    console.log(run(java,["-Xmx96m","-cp",classes,"com.gba2apk.game.CodecDestination"]));
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
