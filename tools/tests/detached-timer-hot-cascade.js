"use strict";
// Guest registers use the normal AOT compiler; a cycle-by-cycle model
// drives cascade events independently of Game's device-window slicing.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {spawnSync}=require("node:child_process");
const root=path.resolve(__dirname,"../.."),tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-hot-cascade-"));
const java=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin/java"):"java";
function run(bin,args,check=true){
    const r=spawnSync(bin,args,{cwd:tmp,encoding:"utf8",timeout:90000});
    if(r.error)throw r.error;
    if(check)assert.equal(r.status,0,r.stdout+r.stderr);
    return r;
}
const sources=d=>fs.readdirSync(d).filter(f=>f.endsWith(".java")).map(f=>path.join(d,f));
function fixture(thumb){
    const rom=Buffer.alloc(0x400,255), keys=[], base=thumb?0x242:0x13c,
        step=thumb?4:8, rd=thumb?4:2, rn=thumb?5:3;
    rom[0xb2]=0x96;rom.writeUInt32LE(0xea00002e,0);rom.writeUInt32LE(0xeafffffe,0xc0);
    const ops=thumb?[0x7000,0x8000,0x6000,0x7800,0x8800,0x6800]:
        [0xe5c00000,0xe1c000b0,0xe5800000,0xe5d00000,0xe1d000b0,0xe5900000];
    ops.forEach((op,i)=>{
        const p=base+i*step;
        if(thumb){rom.writeUInt16LE(op|(rn<<3)|rd,p);rom.writeUInt16LE(0x4770,p+2);}
        else{rom.writeUInt32LE((op|(rn<<16)|(rd<<12))>>>0,p);rom.writeUInt32LE(0xe12fff1e,p+4);}
        keys.push(0x08000000+p+Number(thumb));
    });
    const d=fs.mkdtempSync(path.join(tmp,"fixture-")),romFile=path.join(d,"fixture.gba"),
        profile=path.join(d,"profile.json"),gen=path.join(d,"gen"),cls=path.join(d,"cls"),probe=path.join(d,"HotCascade.java");
    fs.writeFileSync(romFile,rom);fs.writeFileSync(profile,JSON.stringify({seeds:keys,relocations:[]}));
    run(process.execPath,[path.join(root,"tools/recompiler.js"),romFile,"96","--java-dir",gen,"--profile",profile,"--no-cartridge"]);
    fs.unlinkSync(romFile);
    fs.writeFileSync(probe,`
package com.gba2apk.game;
import java.lang.reflect.Method;
final class HotCascade {
    static final int BASE=0x04000100, IF=0x04000202, RD=${rd}, RN=${rn};
    static final boolean THUMB=${thumb};
    static final int[] KEY={${keys.join(",")}}, DIV={1,64,256,1024};
    static int checks;
    static String mutant="";
    static Method advance;
    static final class Model {
        final int[] latch=new int[4],counter=new int[4],phase=new int[4],ctl=new int[4];
        int irq;
        void clock(int span){
            for(int c=0;c<span;c++){
                boolean carry=false;
                for(int i=0;i<4;i++){
                    boolean pulse=false;
                    if((ctl[i]&128)!=0){
                        if((ctl[i]&4)!=0)pulse=carry;
                        else if(++phase[i]==DIV[ctl[i]&3]){phase[i]=0;pulse=true;}
                    }
                    carry=pulse&&counter[i]==65535;
                    if(carry){
                        counter[i]=latch[i];
                        if((ctl[i]&64)!=0)irq|=1<<(3+i);
                    }else if(pulse)counter[i]++;
                }
            }
        }
        void write(int width,int address,int value){
            for(int b=0;b<width;b++){
                int a=address+b,v=(value>>>(8*b))&255;
                if(a==IF||a==IF+1){irq&=~(v<<(8*(a-IF)));continue;}
                int i=(a-BASE)/4,lane=(a-BASE)%4;
                if(lane<2){int shift=8*lane;latch[i]=(latch[i]&~(255<<shift))|(v<<shift);}
                if(lane==2){
                    int next=v&(i==0?0xc3:0xc7);
                    if((ctl[i]&128)==0&&(next&128)!=0){counter[i]=latch[i];phase[i]=0;}
                    ctl[i]=next;
                }
            }
        }
    }
    static void eq(int actual,int expect,String where){
        checks++;
        if(actual!=expect)throw new AssertionError(where+" actual="+Integer.toHexString(actual)+" expected="+Integer.toHexString(expect));
    }
    static int guest(Game g,boolean read,int w,int a,int v){
        int k=KEY[(read?3:0)+(w==1?0:w==2?1:2)];
        g.CPSR=0x1f|(THUMB?32:0);g.R[15]=k&~1;g.R[14]=0x080000c0;g.R[RD]=v;g.R[RN]=a;
        if(Program.run(g,k)==0)throw new AssertionError("missing translated timer instruction");
        eq(g.R[15],0x080000c0,"guest return");
        return g.R[RD];
    }
    static void write(Game g,Model m,int w,int a,int v){guest(g,false,w,a,v);m.write(w,a,v);}
    static void tick(Game g,Model m,int span)throws Exception{advance.invoke(g,span);m.clock(span);}
    static void snap(Game g,Model m,String at){
        for(int i=0;i<4;i++){
            int a=BASE+4*i,n=m.counter[i];
            eq(guest(g,true,1,a,0),n&255,at+" timer low "+i);
            eq(guest(g,true,1,a+1,0),n>>>8,at+" timer high "+i);
            eq(guest(g,true,2,a,0),n,at+" timer half "+i);
            eq(guest(g,true,4,a,0),n|(m.ctl[i]<<16),at+" timer word "+i);
        }
        eq(guest(g,true,2,IF,0),m.irq,at+" IRQ");
    }
    static void scenario(int rate,int group,boolean split)throws Exception {
        Game g=new Game(new byte[0]);Model m=new Model();
        for(int i=3;i>=0;i--){
            int a=BASE+4*i,n=65536-(i==0?2+group:i==1?2:(group&1)==0?1:3);
            int ctl=192|(i==0?rate:4+((rate+i)&3));
            if(!split)write(g,m,4,a,n|(ctl<<16));
            else{write(g,m,1,a,n);write(g,m,1,a+1,n>>>8);write(g,m,2,a+2,ctl|0x7f00);}
        }
        if(mutant.equals("suppress"))guest(g,false,1,BASE+6,0);
        snap(g,m,"startup");
        int period=(2+group)*DIV[rate];
        tick(g,m,period-1);snap(g,m,"before overflow");
        tick(g,m,1);snap(g,m,"first ripple");
        write(g,m,1,BASE+4,0xfd);snap(g,m,"reload does not change live counter");
        tick(g,m,period);snap(g,m,"second ripple uses changed reload");
        if(mutant.equals("ack"))guest(g,false,1,IF,0x78);
        write(g,m,1,IF+1,0xff);snap(g,m,"IF high preserves timer flags");
        write(g,m,1,IF,0x10);snap(g,m,"IF selective byte ack");
        write(g,m,2,IF,0x28);snap(g,m,"IF selective halfword ack");
        write(g,m,1,BASE+6,0x44);
        for(int i=0;i<3;i++){tick(g,m,period+(i==1?1:0));snap(g,m,"disabled follower freezes ripple");}
        write(g,m,2,BASE+4,0xffff);write(g,m,2,BASE+6,0xc7);
        snap(g,m,"restart reload");
        tick(g,m,period-1);snap(g,m,"restarted divider phase");
        tick(g,m,1);snap(g,m,"restarted ripple");
        write(g,m,1,BASE+6,0x84);write(g,m,2,BASE+4,0xfffe);
        tick(g,m,period);snap(g,m,"IRQ disabled without stopping ripple");
    }
    public static void main(String[] args)throws Exception{
        if(!Program.NO_CARTRIDGE)throw new AssertionError("detached output required");
        advance=Game.class.getDeclaredMethod("advance",int.class);advance.setAccessible(true);
        if(args.length>0){mutant=args[0];scenario(0,0,false);return;}
        for(int rate=0;rate<4;rate++)for(int group=0;group<3;group++)for(boolean split:new boolean[]{false,true})scenario(rate,group,split);
        System.out.println("PASS 24 guest hot-cascade scenarios, "+checks+" checks, Thumb="+THUMB);
    }
}
`);
    run(java,["-Xmx300m","-XX:ActiveProcessorCount=2","-m","jdk.compiler/com.sun.tools.javac.Main","-source","8","-target","8",
        "-d",cls,...sources(gen),...sources(path.join(root,"java/src/com/gba2apk/game")),probe]);
    const cmd=["-cp",cls,"com.gba2apk.game.HotCascade"];
    console.log(run(java,cmd).stdout.trim());
    for(const [mutant,label] of [["suppress","startup"],["ack","IF high"]]){
        const r=run(java,[...cmd,mutant],false);
        assert(r.status!==0&&r.stderr.includes(label),"oracle did not detect "+mutant+"\n"+r.stderr);
    }
}
try{
    fixture(false);fixture(true);
    console.log("PASS cascade-enable and over-broad-ack negative controls");
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
