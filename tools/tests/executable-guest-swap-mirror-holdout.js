"use strict";

// Original ARM SWP/SWPB after guest DMA3 has populated and executed a
// relocatable WRAM leaf. No Java bus write or injected executable proof.
const assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {execFileSync}=require("node:child_process");
const {proveArmStartupBanks}=require("../crt-resource-audit");
const root=path.resolve(__dirname,"../.."), base=0x08000000;
const java=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin","java"):"java";
function fixture(thumb){
    const rom=Buffer.alloc(0x580), w=(p,v)=>rom.writeUInt32LE(v>>>0,p),h=(p,v)=>rom.writeUInt16LE(v,p);
    const boot=thumb?0x144:0x1bc,pool=thumb?0x270:0x2fc,donor=thumb?0x4f4:0x52c;
    const dest=thumb?0x0202ca40:0x030041a0,period=thumb?0x40000:0x8000;
    const mirror=dest+7*period,entry=dest|Number(thumb),len=thumb?4:8;
    const l=(p,r,k)=>w(p,0xe59f0000|(r<<12)|(pool+4*k-p-8));
    w(0,0xea000000|((boot-8)>>2));rom[0xb2]=0x96;
    [0x040000d4,base+donor,mirror,0x84000000|len/4,entry,0xa2c749df].forEach((v,i)=>w(pool+4*i,v));
    for(const [ofs,r,k] of [[0,3,0],[4,0,1],[8,1,2],[12,2,3],[20,5,4]])l(boot+ofs,r,k);
    w(boot+16,0xe8a30007); // DMA3
    w(boot+24,0xe1a0e00f);w(boot+28,0xe12fff15); // BLX-equivalent ARMv4T sequence
    w(boot+32,0xe3c55001); // BIC r5,r5,#1
    l(boot+36,1,5);
    w(boot+40,0xe5051004); // STR r1,[r5,#-4], neighbor with non-uniform lanes
    w(boot+44,0xe5851000|len); // STR r1,[r5,#len]
    w(boot+48,0xe3560001); // CMP r6,#1
    w(boot+52,0x01448097); // SWPBEQ r8,r7,[r4]
    w(boot+56,0xe3560004); // CMP r6,#4
    w(boot+60,0x01048097); // SWPEQ r8,r7,[r4]
    w(boot+64,0xeafffffe);
    if(thumb){h(donor,0x202a);h(donor+2,0x4770);}
    else{w(donor,0xe3a0002a);w(donor+4,0xe12fff1e);}
    return {rom,dest,mirror,entry,len,idle:base+boot+64};
}
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-guest-swap-"));
const sources=d=>fs.readdirSync(d).filter(n=>n.endsWith(".java")).map(n=>path.join(d,n));
function run(thumb){
    const {rom,dest,mirror,entry,len,idle}=fixture(thumb);
    const plans=proveArmStartupBanks(rom);
    assert.equal(plans.length,1);assert.deepEqual(plans[0].entryPoints,[entry]);assert.equal(plans[0].dmaDest,mirror);
    const d=path.join(tmp,thumb?"thumb-ewram":"arm-iwram");fs.mkdirSync(d);
    const cart=path.join(d,"fixture.gba"),gen=path.join(d,"gen"),classes=path.join(d,"classes"),check=path.join(d,"GuestSwap.java");
    fs.writeFileSync(cart,rom);
    execFileSync(process.execPath,[path.join(root,"tools/recompiler.js"),cart,"1000","--java-dir",gen,
        "--profile",path.join(root,"tools/profile-empty.json"),"--no-cartridge","--typed-crt"],{cwd:d});
    fs.unlinkSync(cart);

    fs.writeFileSync(check,`package com.gba2apk.game;
final class GuestSwap {
    static final int DEST=${dest},MIRROR=${mirror},ENTRY=${entry},LEN=${len},IDLE=${idle},STEP=LEN/2;
    static final int SENTINEL=0x1138e2, PAYLOAD=0xcf81a596;
    static int raw(Game g,int a){return ((ENTRY&1)!=0?g.ewram[a&0x3ffff]:g.iwram[a&0x7fff])&255;}
    static Game setup(int a,int op){
        Game g=new Game(new byte[0]);g.R[4]=a;g.R[6]=op;g.R[7]=PAYLOAD;g.R[8]=SENTINEL;
        return g;
    }
    static void eq(String label,int got,int want){
        if(got!=want)throw new AssertionError(label+": "+Integer.toHexString(got)+" != "+Integer.toHexString(want));
    }
    static void execute(Game g,int at){
        g.CPSR=0x1f|((ENTRY&1)<<5);g.R[0]=19;g.R[14]=IDLE;g.R[15]=(ENTRY&~1)+at;
        if(Program.run(g,ENTRY+at)==0)throw new AssertionError("missing translated instruction");
        eq("result after retained instruction",g.R[0],at==0?42:19);
        eq("retained PC",g.R[15],at==0?DEST+STEP:IDLE);
    }
    public static void main(String[] args){
        if(!Program.NO_CARTRIDGE)throw new AssertionError("unexpected cartridge");
        int count=0;
        for(int alias:new int[]{DEST,MIRROR})for(int width:new int[]{1,4})
        for(int ofs=-4;ofs<LEN+4;ofs++)for(int take=0;take<2;take++) {
            Game control=setup(alias+ofs,0);control.stepFrame(400000);
            eq("guest seeded lower neighbor",control.rw(DEST-4),0xa2c749df);
            eq("guest seeded upper neighbor",control.rw(DEST+LEN),0xa2c749df);
            Game g=setup(alias+ofs,take!=0?width:0);
            int low=ofs&-width;
            boolean denied=take!=0&&low<LEN&&low+width>0;
            try {
                g.stepFrame(400000);
                if(denied)throw new AssertionError("SWP read executable-only byte as data");
                eq("translated guest reached idle",g.R[15],IDLE);
            } catch(IllegalStateException e){
                if(!denied||!e.getMessage().contains(((ENTRY&1)!=0?"dato EWRAM":"dato IWRAM")+" no convertido"))throw e;
            }
            eq("initial original leaf executed",g.R[0],42);
            eq("original guest DMA mirror",g.rw(0x040000d8),MIRROR);
            int old=0;
            for(int i=0;i<width;i++)old|=raw(control,DEST+low+i)<<(8*i);
            if(width==4)old=Integer.rotateRight(old,(ofs&3)*8);
            eq("SWP atomic old-value output",g.R[8],take!=0&&!denied?old:SENTINEL);
            for(int i=-4;i<LEN+4;i++){
                int expected=take!=0&&!denied&&i>=low&&i<low+width?(PAYLOAD>>>(8*(i-low)))&255:raw(control,DEST+i);
                eq("canonical byte "+i,raw(g,DEST+i),expected);
                if(take!=0&&!denied&&i>=low&&i<low+width)eq("mirror bus lane "+i,g.rb(MIRROR+i)&255,expected);
            }
            // Retained original key bodies and both instruction boundaries must
            // survive skipped SWP, adjacent SWP, and overlapping denied SWP.
            for(int i=0;i<LEN;i+=STEP)execute(g,i);
            count++;
        }
        System.out.println("PASS "+count+" detached guest SWP/SWPB mirror and dispatch cases");
    }
}
`);
    execFileSync(java,["-Xmx360m","-XX:ActiveProcessorCount=1","-m","jdk.compiler/com.sun.tools.javac.Main",
        "-source","8","-target","8","-d",classes,...sources(gen),...sources(path.join(root,"java/src/com/gba2apk/game")),check],{cwd:d,stdio:"inherit"});
    execFileSync(java,["-Xmx96m","-cp",classes,"com.gba2apk.game.GuestSwap"],{cwd:d,stdio:"inherit"});
}
try{run(false);run(true);}finally{fs.rmSync(tmp,{recursive:true,force:true});}
