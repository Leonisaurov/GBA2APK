"use strict";
// Synthetic ROM. All writes to DMA, IE, IF, IME, and the IRQ vector are from guest code.
// The Java harness observes boundaries only: it never writes or calls the guest's interrupt state.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
    path=require("node:path"),{execFileSync}=require("node:child_process");
const root=process.env.GBA_IRQ_TEST_ROOT||path.resolve(__dirname,"../..");
const B=0x08000000;
const specs=[
    {start:0xc0,handler:0x340,pool:0x500,first:3,second:0,swap:false},
    {start:0x180,handler:0x2b0,pool:0x600,first:0,second:3,swap:true}
];
function fixture(s,mutant=false){
    const rom=Buffer.alloc(0x800,0xff);
    rom[0xb2]=0x96;
    const wr=(off,n)=>rom.writeUInt32LE(n>>>0,off);
    let at=s.start,pool=s.pool,labels={},branches=[];
    function emit(w){wr(at,w);at+=4;}
    function lit(r,v){const d=pool-at-8;assert(d>=0&&d<=4095);emit(0xe59f0000|r<<12|d);wr(pool,v);pool+=4;}
    function half(load,rd,rn,d){assert(d>=0&&d<256);emit((load?0xe1d000b0:0xe1c000b0)|rn<<16|rd<<12|(d&240)<<4|d&15);}
    function word(load,rd,rn,d=0){emit((load?0xe5900000:0xe5800000)|rn<<16|rd<<12|d);}
    function mov(r,imm){assert(imm>=0&&imm<256);emit(0xe3a00000|r<<12|imm);}
    function br(label,cond=14){branches.push([at,label,cond]);emit(0);}
    function mark(label){labels[label]=at;}
    const ram=0x02000100,io=0x04000200;
    const mask1=1<<(8+s.first),mask2=1<<(8+s.second),both=mask1|mask2;
    const value0=0x51b1,value3=0xed63;
    branches.push([0,"main",14]);mark("main");
    lit(0,0x03007ffc);lit(1,B+s.handler);word(false,1,0); // original guest vector store
    lit(0,io);mov(1,0);half(false,1,0,8); // IME disabled during both DMA requests
    lit(1,mask1);half(false,1,0,0);
    lit(0,ram);lit(1,(value3<<16)|value0);word(false,1,0);
    for(const channel of s.swap?[3,0]:[0,3]){
        const lane=channel===0?0:2;
        lit(0,0x040000b0+12*channel);lit(1,ram+lane);word(false,1,0);
        lit(1,ram+0x20+lane);word(false,1,0,4);
        lit(1,0xc0000001);word(false,1,0,8);
    }
    // A real encoded edge makes the handler discoverable without a profile or scan assumption.
    // It is never executed by the primary path: the just-written initialized word is nonzero.
    lit(0,ram);word(true,1,0);emit(0xe3510000);br("handler",0);
    br("pendingDisabled");
    mark("pendingDisabled");
    lit(0,io);mov(1,1);half(false,1,0,8);br("onlyFirst");
    mark("onlyFirst");
    lit(0,io);mov(1,0);half(false,1,0,0);br("noSelected");
    mark("noSelected");
    lit(0,io);lit(1,mask2);half(false,1,0,0);br("second");
    mark("second");br("second"); // pending must not repeat once the second source was acknowledged
    assert(at<=s.handler);
    at=s.handler;mark("handler");
    const [base,selected,pending,scratch]=s.swap?[3,2,0,1]:[0,1,2,3];
    lit(base,io);half(true,selected,base,0);half(true,pending,base,2);
    // Record the raw pending mask, then ACK exactly its intersection with IE.
    // IE chooses the slot: raw IF halfwords at +0x30/+0x34, W1C masks at
    // +0x38/+0x3c. Each slot has an adjacent untouched halfword.
    lit(scratch,mask1);
    emit(0xe1500000|selected<<16|scratch); // CMP selected, first source mask
    lit(scratch,ram+0x30);
    emit(0x12800004|scratch<<16|scratch<<12); // ADDNE scratch,#4
    half(false,pending,scratch,0);
    emit(0xe0000000|selected<<16|selected<<12|pending); // AND selected, selected, pending
    half(false,selected,scratch,8);
    half(false,mutant?pending:selected,base,2);
    emit(0xe12fff1e);
    assert(at<s.pool);
    for(const [from,name,cond] of branches){assert(name in labels);const d=(labels[name]-from-8)>>2;
        wr(from,(cond<<28)|0x0a000000|(d&0xffffff));}
    return {rom,ram,io,mask1,mask2,both,value0,value3,labels};
}
function sources(d){return fs.readdirSync(d).filter(f=>f.endsWith(".java")).map(f=>path.join(d,f));}
function run(exe,args){return execFileSync(exe,args,{cwd:root,encoding:"utf8",stdio:"pipe",maxBuffer:5*1024*1024});}
function verify(s,mutant,temp){
    const f=fixture(s,mutant), d=fs.mkdtempSync(path.join(temp,"guest-")),gen=path.join(d,"gen"),
        classes=path.join(d,"classes"),cart=path.join(d,"test.gba"),probe=path.join(d,"DmaIrqProbe.java");
    fs.mkdirSync(classes);fs.writeFileSync(cart,f.rom);
    run(process.execPath,["tools/recompiler.js",cart,"128","--profile","tools/profile-empty.json","--java-dir",gen,"--no-cartridge"]);
    fs.unlinkSync(cart);
    const key=k=>B+f.labels[k];
    fs.writeFileSync(probe,`
package com.gba2apk.game;
public final class DmaIrqProbe {
    static void eq(int got,int want,String label){if(got!=want)throw new AssertionError(label+": expected "+Integer.toHexString(want)+" got "+Integer.toHexString(got));}
    public static void main(String[] a){
        if(!Program.NO_CARTRIDGE)throw new AssertionError("expected detached program");
        Game g=new Game(new byte[0]);int[] seen=new int[5];int[] irqPending=new int[2];
        final int io=${f.io},ram=${f.ram};
        g.blockObserver=pc->{
            if(pc==${key("pendingDisabled")}){
                eq(seen[0]++,0,"IME disabled visit");eq(seen[4],0,"no delivery with IME disabled");
                eq(g.rh(io+2),${f.both},"both DMA sources pending");
                eq(g.rh(io+8),0,"IME begins disabled");
                eq(g.rh(ram+0x20),${f.value0},"DMA0 wrote payload");
                eq(g.rh(ram+0x22),${f.value3},"DMA3 wrote payload");
            }else if(pc==${key("handler")}){
                int i=seen[4]++;
                if(i>=2)throw new AssertionError("unexpected extra delivery");
                eq(g.CPSR&0xbf,0x92,"ARM IRQ mode with CPU IRQ disabled");
                eq(g.reg(14),Game.IRQ_RETURN,"BIOS return token");
                eq(g.rh(io),i==0?${f.mask1}:${f.mask2},"selected IE source");
                irqPending[i]=g.rh(io+2);
            }else if(pc==${key("onlyFirst")}){
                eq(seen[1]++,0,"first checkpoint");
                eq(seen[4],1,"only the first source delivered");
                eq(g.CPSR&0xbf,0x1f,"system mode restored");
                eq(g.rh(io+2),${f.mask2},"masked second request survives first W1C");
                eq(g.rh(ram+0x30),${f.both},"first handler saw both pending");
                eq(g.rh(ram+0x38),${f.mask1},"only first bit acknowledged");
                eq(g.rh(ram+0x34),0,"second handler not yet run");
            }else if(pc==${key("noSelected")}){
                eq(seen[2]++,0,"IE disabled visit");
                eq(seen[4],1,"no extra delivery with IE zero");
                eq(g.rh(io+2),${f.mask2},"second still pending with no IE");
            }else if(pc==${key("second")})seen[3]++;
        };
        for(int i=0;i<2;i++)g.stepLogicFrame(900000);
        eq(seen[4],2,"two deliveries in total");eq(seen[0]+seen[1]+seen[2],3,"every barrier observed");
        if(seen[3]<2)throw new AssertionError("did not observe post-IRQ loop");
        eq(irqPending[0],${f.both},"both flags visible at first entry");
        eq(irqPending[1],${f.mask2},"only remaining bit visible at second entry");
        eq(g.rh(ram+0x34),${f.mask2},"second handler pending snapshot");
        eq(g.rh(ram+0x36),0,"adjacent log halfword untouched");
        eq(g.rh(ram+0x3c),${f.mask2},"only second bit acknowledged");
        eq(g.rh(io+2),0,"no pending bits after both handlers");
        eq(g.CPSR&0xbf,0x1f,"system mode restored after both");
    }
}`);
    const java=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin/java"):"java";
    run(java,["-Xmx320m","-XX:ActiveProcessorCount=1","-m","jdk.compiler/com.sun.tools.javac.Main",
        "-source","8","-target","8","-d",classes,...sources(gen),...sources(path.join(root,"java/src/com/gba2apk/game")),probe]);
    const launch=()=>run(java,["-Xmx96m","-cp",classes,"com.gba2apk.game.DmaIrqProbe"]);
    if(mutant)assert.throws(launch,e=>e.status===1&&e.stderr.includes("masked second request survives first W1C:"));
    else launch();
}
const temp=fs.mkdtempSync(path.join(os.tmpdir(),"irq-split-pending-"));
try{
    for(const s of specs){verify(s,false,temp);verify(s,true,temp);}
    console.log("Pending DMA IRQ: two relocations and reversed IE/DMA order; two detached JVM passes and two overbroad ACK mutations detected");
}finally{fs.rmSync(temp,{recursive:true,force:true});}
