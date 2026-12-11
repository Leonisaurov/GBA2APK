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
final class DynamicCopySource {
    static final int[] TARGETS={${seeds.join(",")}};
    static final int E=0x02000000, I=0x03000000;
    static void check(boolean ok,String why){if(!ok)throw new AssertionError(why);}
    static byte[] mem(int at,byte[] ew,byte[] iw){return ((at>>>24)&15)==2?ew:iw;}
    static int address(int at){return ((at>>>24)&15)==2?at&0x3ffff:at&0x7fff;}
    static void test(int form,boolean thumb,int which) {
        int step=form==0?2:4,n=form==2?8:6,control=(form==1?0x04000000:0)|(form==2?5:n);
        int src=I+0x2620,dest=E+0xb00,opaque=src+4;
        boolean conflict=true,veneer=false;
        switch(which){
            case 0:break;
            case 1:src+=0x8000;break;
            case 2:src=E+0xa00;opaque=src+4;dest=I+0x3100;break;
            case 3:src=E+0x40a00;opaque=E+0xa04;break;
            case 4:veneer=true;break;
            case 5:dest=src+step;conflict=false;break;
            case 6:dest=src+0x8000+step;conflict=false;break;
            case 7:opaque=src+step*n;conflict=false;break;
            case 8:control|=0x01000000;conflict=false;break;
            case 9:control|=0x01000000;opaque=src;break;
            default:throw new AssertionError();
        }
        String label=(thumb?"Thumb":"ARM")+" form="+form+" case="+which;
        Game g=new Game(new byte[0]);
        for(int i=0;i<0x8000;i++)g.iwram[i]=(byte)(i*29^(i>>>7)^0x5d);
        for(int i=0;i<0x40000;i++)g.ewram[i]=(byte)(i*37^(i>>>5)^0xc2);
        g.R[0]=0x080004c0;g.R[1]=opaque;g.R[2]=0x84000004;
        if(veneer)g.installTypedCrtForwarders(g.R[0],g.R[1],g.R[2],new int[]{TARGETS[1]});
        else g.installTypedRamBank(opaque,4,new int[]{0,4},new int[0],new int[0]);
        byte[] ew=g.ewram.clone(),iw=g.iwram.clone();
        if(!conflict){
            int s=src,d=dest;
            for(int i=0;i<n;i++,d+=step){
                byte[] sm=mem(s,ew,iw),dm=mem(d,ew,iw);
                System.arraycopy(sm,address(s),dm,address(d),step);
                if((control&0x01000000)==0)s+=step;
            }
        }
        int key=TARGETS[(form==2?2:0)+(thumb?1:0)];
        g.R[0]=src+step-1;g.R[1]=dest+step-1;g.R[2]=control;g.R[7]=0;g.R[15]=key&~1;
        g.CPSR=0xdf|(thumb?32:0);
        boolean rejected=false;
        try{g.stepLogicFrame(128);}
        catch(IllegalStateException e){
            if(!conflict||!e.getMessage().startsWith(veneer?"lectura de opcode CRT traducido":
                    ((opaque>>>24)==2?"dato EWRAM no convertido":"dato IWRAM no convertido")))throw e;
            rejected=true;
        }
        check(rejected==conflict,label+" refusal outcome");
        check(Arrays.equals(g.ewram,ew)&&Arrays.equals(g.iwram,iw),label+" unexpected RAM change");
        check(g.R[0]==src+step-1&&g.R[1]==dest+step-1&&g.R[2]==control&&
            g.R[7]==(conflict?0:0x79),label+" registers or continuation");
        if(conflict&&!veneer)g.requireStartupCode(opaque,4);
    }
    public static void main(String[] args) {
        check(Program.NO_CARTRIDGE,"must be detached");
        for(int form=0;form<3;form++)for(boolean thumb:new boolean[]{false,true})
            for(int which=0;which<10;which++)test(form,thumb,which);
        System.out.println("PASS 24 exact CpuSet/FastSet copies and 36 atomic unreadable-source refusals");
    }
}
`;
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"bios-dynamic-copy-source-"));
try{
    const cart=path.join(tmp,"guest.gba"),gen=path.join(tmp,"gen"),classes=path.join(tmp,"classes"),
        profile=path.join(tmp,"profile.json"),file=path.join(tmp,"DynamicCopySource.java");
    fs.writeFileSync(cart,fixture);fs.writeFileSync(file,probe);
    fs.writeFileSync(profile,JSON.stringify({seeds,relocations:[]}));
    run(process.execPath,["tools/recompiler.js",cart,"160","--profile",profile,"--java-dir",gen,"--no-cartridge"]);
    fs.unlinkSync(cart);
    run(java,["-Xmx300m","-XX:ActiveProcessorCount=1","-m","jdk.compiler/com.sun.tools.javac.Main",
        "-source","8","-target","8","-d",classes,...sources(gen),...sources(path.join(root,"java/src/com/gba2apk/game")),file]);
    console.log(run(java,["-Xmx96m","-cp",classes,"com.gba2apk.game.DynamicCopySource"]));
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
