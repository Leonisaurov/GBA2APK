"use strict";
// Stock ARM/Thumb MMIO against a scanline-level contract. No claim about
// HBlank subline timing or physical interrupt arbitration.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {spawnSync}=require("node:child_process");
const root=path.resolve(__dirname,"../.."),tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-vcount-irq-"));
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
        profile=path.join(d,"profile.json"),gen=path.join(d,"gen"),cls=path.join(d,"cls"),probe=path.join(d,"VCountCrossings.java");
    fs.writeFileSync(romFile,rom);fs.writeFileSync(profile,JSON.stringify({seeds:keys,relocations:[]}));
    run(process.execPath,[path.join(root,"tools/recompiler.js"),romFile,"96","--java-dir",gen,"--profile",profile,"--no-cartridge"]);
    fs.unlinkSync(romFile);
    fs.writeFileSync(probe,`
package com.gba2apk.game;
import java.lang.reflect.Method;
final class VCountCrossings {
    static final int IO=0x04000000, DISP=IO+4, IF=IO+0x202;
    static final int LINE=1232, LINES=228, RD=${rd}, RN=${rn};
    static final boolean THUMB=${thumb};
    static final int[] KEY={${keys.join(",")}};
    static Method advance;
    static int checks,cases;
    static String mutant="";
    static final class Screen {
        int position,frame,compare,mask,irq;
        int row(){return position/LINE;}
        void advance(int n){
            int crossed=(position%LINE+n)/LINE, before=row();
            for(int j=1;j<=crossed;j++){
                int row=(before+j)%LINES;
                if(row==0)frame++;
                if(row==160&&(mask&8)!=0)irq|=1;
                if(row==compare&&(mask&32)!=0)irq|=4;
            }
            position=(position+n)%(LINE*LINES);
        }
        int status(){
            int y=row();
            // Exclude HBlank bit explicitly: this tests entry events only.
            return (compare<<8)|mask|(y>=160&&y<227?1:0)|(y==compare?4:0);
        }
    }
    static void eq(int a,int b,String where){
        checks++;
        if(a!=b)throw new AssertionError(where+" actual="+Integer.toHexString(a)+" expected="+Integer.toHexString(b));
    }
    static int guest(Game g,boolean read,int w,int a,int v){
        int k=KEY[(read?3:0)+(w==1?0:w==2?1:2)];
        g.CPSR=0x1f|(THUMB?32:0);g.R[15]=k&~1;g.R[14]=0x080000c0;g.R[RD]=v;g.R[RN]=a;
        if(Program.run(g,k)==0)throw new AssertionError("missing translated display MMIO");
        eq(g.R[15],0x080000c0,"guest return");
        return g.R[RD];
    }
    static void put(Game g,int w,int a,int v){guest(g,false,w,a,v);}
    static int get(Game g,int w,int a){return guest(g,true,w,a,0);}
    static void snap(Game g,Screen m,String tag){
        eq(get(g,2,DISP)&~2,m.status(),tag+" DISPSTAT");
        eq(get(g,1,DISP+2),m.row(),tag+" VCOUNT");
        eq(get(g,4,DISP)&~2,m.status()|(m.row()<<16),tag+" paired DISPSTAT/VCOUNT");
        eq(get(g,2,IF),m.irq,tag+" IF");
        eq(g.frames(),m.frame,tag+" frame rollover");
    }
    static void tick(Game g,Screen m,int n)throws Exception{advance.invoke(g,n);m.advance(n);}
    static void config(Game g,Screen m,int c,int mask,boolean split){
        m.compare=c;m.mask=mask;
        if(split){
            put(g,1,DISP+1,c);
            put(g,1,DISP,mask|0xc7);
        }else put(g,4,DISP,0xffff0000|(c<<8)|mask|0xc7); // VCOUNT is read-only.
    }
    static void scenario(int target,boolean split,boolean vblank)throws Exception{
        Game g=new Game(new byte[0]);Screen m=new Screen();
        // Independent high-lane IRQ source (keypad), no use of private IF vars.
        put(g,2,IO+0x132,0xc001);g.keys(1);m.irq=0x1000;
        config(g,m,target,0x20|(vblank?8:0),split);
        snap(g,m,"initial");
        int[] interesting={1,2,159,160,161,226,227,228,229};
        for(int next:interesting){
            int before=next*LINE-1-(m.frame*LINES*LINE+m.position);
            if(before<0)throw new AssertionError("non-monotone line schedule");
            tick(g,m,before);snap(g,m,"line "+next+" minus one");
            tick(g,m,1);
            if(mutant.equals("compare-lost")&&next==160)put(g,1,IF,4);
            snap(g,m,"line "+next+" entry");
            if(next==160){
                if(mutant.equals("ack-wide"))put(g,2,IF,0x1001);
                put(g,1,IF,1);m.irq&=~1;
                snap(g,m,"low ACK preservation");
            }
            if(next==161){put(g,1,IF+1,0x10);m.irq&=~0x1000;snap(g,m,"high ACK preservation");}
            if(next==226 && target!=227){
                // A new comparator is programmed while the clock is active,
                // but only for a later line; no same-line write-edge claim.
                put(g,1,DISP+1,227);m.compare=227;snap(g,m,"future comparator retarget");
            }
            if(next==227){put(g,2,IF,4);m.irq&=~4;snap(g,m,"compare ACK");}
        }
        cases++;
    }
    static void zeroWrap(boolean split)throws Exception{
        Game g=new Game(new byte[0]);Screen m=new Screen();
        config(g,m,0,32,split);snap(g,m,"initial line zero does not set event");
        tick(g,m,LINE*LINES-1);snap(g,m,"zero wrap minus one");
        tick(g,m,1);snap(g,m,"zero wrap raises comparator IRQ");
        cases++;
    }
    public static void main(String[] args)throws Exception{
        if(!Program.NO_CARTRIDGE)throw new AssertionError("detached output required");
        advance=Game.class.getDeclaredMethod("advance",int.class);advance.setAccessible(true);
        if(args.length>0){mutant=args[0];scenario(160,false,true);return;}
        for(boolean split:new boolean[]{false,true}){
            for(int target:new int[]{1,2,159,160,161,226,227,255})
                for(boolean vb:new boolean[]{false,true})scenario(target,split,vb);
            zeroWrap(split);
        }
        System.out.println("PASS "+cases+" VCOUNT crossing scenarios, "+checks+" observations, Thumb="+THUMB);
    }
}
`);
    run(java,["-Xmx300m","-XX:ActiveProcessorCount=2","-m","jdk.compiler/com.sun.tools.javac.Main","-source","8","-target","8",
        "-d",cls,...sources(gen),...sources(path.join(root,"java/src/com/gba2apk/game")),probe]);
    const cmd=["-cp",cls,"com.gba2apk.game.VCountCrossings"];
    console.log(run(java,cmd).stdout.trim());
    for(const [name,label] of [["compare-lost","line 160 entry IF"],["ack-wide","low ACK preservation IF"]]){
        const mutant=run(java,[...cmd,name],false);
        assert(mutant.status!==0&&mutant.stderr.includes(label),"undetected contract violation: "+name+"\n"+mutant.stderr);
    }
}
try{
    fixture(false);fixture(true);
    console.log("PASS lost compare event and wide acknowledge controls");
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
