"use strict";
// Real translated ARM/Thumb BIOS affine SWIs with resident input.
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
const services=[0x0e,0x0f], fixture=Buffer.alloc(0x580,255);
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
final class AffineStoreLock {
    static final int[] TARGETS={${seeds.join(",")}};
    static final int E=0x02000000, I=0x03000000;
    static void check(boolean ok,String why){if(!ok)throw new AssertionError(why);}
    static byte[] mem(int at,byte[] ew,byte[] iw){return ((at>>>24)&15)==2?ew:iw;}
    static int address(int at){return ((at>>>24)&15)==2?at&0x3ffff:at&0x7fff;}
    static void store(int at,int width,int value,byte[] ew,byte[] iw){
        int p=at&~(width-1);
        for(int k=0;k<width;k++)mem(p+k,ew,iw)[address(p+k)]=(byte)(value>>>(8*k));
    }
    static void test(boolean object,boolean thumb,int which) {
        int src=E+0x600, base=I+0x2100,n=2,dest=base,stride=2,lock=base+4;
        boolean conflict=true;
        switch(which){
            case 0:break; // after first coefficient
            case 1:lock=base+(object?8:16);break; // after first record
            case 2:dest+=1;lock=base+(object?16:32);conflict=false;break; // alignment and adjacency
            case 3:dest=I+0x7ffc;lock=I;break; // alias wraps physical address
            case 4:dest=E+0xfffffc;lock=I;break; // EWRAM → IWRAM
            case 5:dest=0x1300a100;break; // high region alias of IWRAM
            case 6:n=0;lock=base;conflict=false;break;
            case 7:if(object){stride=0x20;lock=base+0x10;}
                   else{dest+=3;lock=base+0x20;}conflict=false;break;
            case 8:if(object){dest+=0x81;stride=-3;lock=base+0x70;}
                   else{dest+=2;lock=base+0x18;}break;
            case 9:if(object){stride=0;lock=base+4;}
                   else{dest=I+0x7ffc;lock=I+0x40;}conflict=false;break;
            case 10:src=I+0x5000;dest=I+0xd000+(object?8:20);lock=I+0x5060;
                    conflict=false;break; // output mutates the next input through a mirror
            default:throw new AssertionError();
        }
        String label=(thumb?"Thumb":"ARM")+" object="+object+" case="+which;
        Game g=new Game(new byte[0]);
        for(int i=0;i<0x8000;i++)g.iwram[i]=(byte)(i*29^(i>>>7)^0x5d);
        for(int i=0;i<0x40000;i++)g.ewram[i]=(byte)(i*37^(i>>>5)^0xc2);
        for(int i=0;i<2;i++){
            int pos=src+i*(object?8:20),aff=pos;
            if(!object){
                g.ww(pos,0x400+i);g.ww(pos+4,0x800+i);
                g.wh(pos+8,2+i);g.wh(pos+10,4+i);
                aff+=12;
            }
            g.wh(aff,i==0?0x100:-0x400);g.wh(aff+2,i==0?0x200:0x800);
            g.wh(aff+4,i==0?0:0x4000);
        }
        g.R[0]=0x080004c0;g.R[1]=lock;g.R[2]=0x84000004;
        g.installTypedCrtForwarders(g.R[0],g.R[1],g.R[2],new int[]{TARGETS[1]});
        byte[] ew=g.ewram.clone(),iw=g.iwram.clone();
        if(!conflict){
            int to=dest;
            for(int i=0;i<n;i++){
                // Exact Q14 identity at 0 and quarter turn at 64, including
                // the sign of an affine scale and a negative source position.
                int[] values=i==0?new int[]{0x100,0,0,0x200}:new int[]{0,0x400,0x800,0};
                boolean affected=which==10&&i==1;
                if(affected)values=object?new int[]{0x100,0,0,0}:new int[]{0,0,0,0};
                for(int j=0;j<4;j++)store(to+j*stride,2,values[j],ew,iw);
                if(object)to+=4*stride;
                else{
                    store(to+8,4,affected?0x100:i==0?0x200:0x401-0x400*5,ew,iw);
                    store(to+12,4,affected?0x02000000:i==0?0:0x801-0x800*3,ew,iw);
                    to+=16;
                }
            }
        }
        int key=TARGETS[(object?2:0)+(thumb?1:0)];
        g.R[0]=src;g.R[1]=dest;g.R[2]=n;g.R[3]=stride;
        g.R[7]=0;g.R[15]=key&~1;g.CPSR=0xdf|(thumb?32:0);
        boolean rejected=false;
        try{g.stepLogicFrame(128);}
        catch(IllegalStateException e){
            if(!conflict||!e.getMessage().startsWith("reescritura de puente CRT traducido"))throw e;
            rejected=true;
        }
        check(rejected==conflict,label+" lock result");
        check(Arrays.equals(g.ewram,ew)&&Arrays.equals(g.iwram,iw),label+" unexpected RAM change");
        check(g.R[0]==src&&g.R[1]==dest&&g.R[2]==n&&g.R[3]==stride&&
            g.R[7]==(conflict?0:0x79),label+" registers or continuation");
        g.requireTypedCrtCode(lock,12);
    }
    public static void main(String[] args) {
        check(Program.NO_CARTRIDGE,"must be detached");
        for(boolean object:new boolean[]{false,true})for(boolean thumb:new boolean[]{false,true})
            for(int scenario=0;scenario<11;scenario++)test(object,thumb,scenario);
        System.out.println("PASS 20 exact detached affine outputs and 24 atomic sparse-write refusals");
    }
}
`;
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"bios-affine-store-"));
try{
    const cart=path.join(tmp,"guest.gba"),gen=path.join(tmp,"gen"),classes=path.join(tmp,"classes"),
        profile=path.join(tmp,"profile.json"),file=path.join(tmp,"AffineStoreLock.java");
    fs.writeFileSync(cart,fixture);fs.writeFileSync(file,probe);
    fs.writeFileSync(profile,JSON.stringify({seeds,relocations:[]}));
    run(process.execPath,["tools/recompiler.js",cart,"160","--profile",profile,"--java-dir",gen,"--no-cartridge"]);
    fs.unlinkSync(cart);
    run(java,["-Xmx300m","-XX:ActiveProcessorCount=1","-m","jdk.compiler/com.sun.tools.javac.Main",
        "-source","8","-target","8","-d",classes,...sources(gen),...sources(path.join(root,"java/src/com/gba2apk/game")),file]);
    console.log(run(java,["-Xmx96m","-cp",classes,"com.gba2apk.game.AffineStoreLock"]));
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
