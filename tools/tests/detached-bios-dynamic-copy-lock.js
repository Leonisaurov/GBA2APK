"use strict";
// Real translated ARM/Thumb BIOS copy SWIs with resident input.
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
const services=[0x0b,0x0c], fixture=Buffer.alloc(0x580,255);
fixture[0xb2]=0x96;
const seeds=[];
for(const [i,service] of services.entries()){
    const a=0x170+0x40*i,t=0x306+0x66*i;
    if(!i)fixture.writeUInt32LE((0xea000000|((a-8)>>2))>>>0,0);
    [0xef000000|(service<<16),0xe3a07079,0xef030000,0xeafffffe]
        .forEach((w,j)=>fixture.writeUInt32LE(w>>>0,a+4*j));
    [0xdf00|service,0x2779,0xdf03,0xe7fe].forEach((w,j)=>fixture.writeUInt16LE(w,t+2*j));
    seeds.push(0x08000000+a,0x08000001+t);
}
const probe=`
package com.gba2apk.game;
import java.util.Arrays;
final class DynamicCopyLock {
    static final int[] TARGETS={${seeds.join(",")}};
    static final int E=0x02000000, I=0x03000000;
    static void check(boolean ok,String why){if(!ok)throw new AssertionError(why);}
    static byte[] mem(int at,byte[] ew,byte[] iw){return ((at>>>24)&15)==2?ew:iw;}
    static int address(int at){return ((at>>>24)&15)==2?at&0x3ffff:at&0x7fff;}
    static void test(int form,boolean thumb,boolean fill,int which) {
        int step=form==0?2:4, n=form==2?8:6;
        int control=(fill?0x01000000:0)|(form==1?0x04000000:0)|(form==2?5:n);
        int source=E+0x509, dest, lock;
        boolean conflict;
        switch(which){
            case 0:dest=I+0x2100;lock=I+0x2104;conflict=true;break;
            case 1:dest=I+0xa100;lock=I+0x2104;conflict=true;break;
            case 2:dest=I+0x7ffc;lock=I;conflict=true;break;
            case 3:dest=E+0xfffffc;lock=I;conflict=true;break;
            case 4:dest=0x13007ffc;lock=I;conflict=true;break;
            case 5:dest=I+0xa100;lock=I+0x2100+n*step;conflict=false;break;
            case 6:dest=I+0x2104;source=I+0x2100;lock=I+0x2160;conflict=false;break;
            case 7:dest=I+0xa104;source=I+0x2100;lock=I+0x2160;conflict=false;break;
            case 8:dest=I+0x2100;source=I+0xa104;lock=I+0x2160;conflict=false;break;
            case 9:dest=I+0x7ffc;lock=I+0x40;conflict=false;break;
            case 10:dest=I+0x2100;lock=dest;n=0;control&=~0x1fffff;conflict=false;break;
            case 11:dest=I+0x2100;lock=dest;source=0x00000200;conflict=false;break;
            default:throw new AssertionError();
        }
        String label=(thumb?"Thumb":"ARM")+" form="+form+" fill="+fill+" case="+which;
        Game g=new Game(new byte[0]);
        for(int i=0;i<0x8000;i++)g.iwram[i]=(byte)(i*29^(i>>>7)^0x5d);
        for(int i=0;i<0x40000;i++)g.ewram[i]=(byte)(i*37^(i>>>5)^0xc2);
        g.R[0]=0x080004c0;g.R[1]=lock;g.R[2]=0x84000004;
        g.installTypedCrtForwarders(g.R[0],g.R[1],g.R[2],new int[]{TARGETS[1]});
        byte[] ew=g.ewram.clone(),iw=g.iwram.clone();
        // Deliberately model the guest's forward, per-access overlap behavior;
        // a snapshot/memmove implementation does not match these controls.
        if(!conflict&&which!=11){
            int s=source&~(step-1),d=dest;
            for(int i=0;i<n;i++,d+=step){
                byte[] sm=mem(s,ew,iw),dm=mem(d,ew,iw);
                System.arraycopy(sm,address(s),dm,address(d),step);
                if(!fill)s+=step;
            }
        }
        int key=TARGETS[(form==2?2:0)+(thumb?1:0)];
        g.R[0]=source;g.R[1]=dest+step-1;g.R[2]=control;g.R[7]=0;g.R[15]=key&~1;
        g.CPSR=0xdf|(thumb?32:0);
        boolean rejected=false;
        try{g.stepLogicFrame(128);}
        catch(IllegalStateException e){
            if(!conflict||!e.getMessage().startsWith("reescritura de puente CRT traducido"))throw e;
            rejected=true;
        }
        check(rejected==conflict,label+" lock result");
        check(Arrays.equals(g.ewram,ew)&&Arrays.equals(g.iwram,iw),label+" unexpected RAM change");
        check(g.R[0]==source&&g.R[1]==dest+step-1&&g.R[2]==control&&g.R[7]==(conflict?0:0x79),label+" registers or continuation");
        g.requireTypedCrtCode(lock,12);
    }
    public static void main(String[] args) {
        check(Program.NO_CARTRIDGE,"must be detached");
        for(int form=0;form<3;form++)for(boolean thumb:new boolean[]{false,true})
            for(boolean fill:new boolean[]{false,true})for(int which=0;which<12;which++)test(form,thumb,fill,which);
        System.out.println("PASS 84 exact detached CpuSet/FastSet positives and 60 atomic protected-copy refusals");
    }
}
`;
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"bios-dynamic-copy-"));
try{
    const cart=path.join(tmp,"guest.gba"),gen=path.join(tmp,"gen"),classes=path.join(tmp,"classes"),
        profile=path.join(tmp,"profile.json"),file=path.join(tmp,"DynamicCopyLock.java");
    fs.writeFileSync(cart,fixture);fs.writeFileSync(file,probe);
    fs.writeFileSync(profile,JSON.stringify({seeds,relocations:[]}));
    run(process.execPath,["tools/recompiler.js",cart,"160","--profile",profile,"--java-dir",gen,"--no-cartridge"]);
    fs.unlinkSync(cart);
    run(java,["-Xmx300m","-XX:ActiveProcessorCount=1","-m","jdk.compiler/com.sun.tools.javac.Main",
        "-source","8","-target","8","-d",classes,...sources(gen),...sources(path.join(root,"java/src/com/gba2apk/game")),file]);
    console.log(run(java,["-Xmx96m","-cp",classes,"com.gba2apk.game.DynamicCopyLock"]));
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
