"use strict";

// Live bus test, not a receipt. Original guest ARM initializes the WRAM
// donors, writes DMA MMIO and samples the retained DMA latch through a
// second transfer from an address that does not drive the DMA read bus.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
    path=require("node:path"),{spawnSync}=require("node:child_process");
const root=process.env.GBA_DMA_LATCH_TEST_ROOT||path.resolve(__dirname,"../..");
const B=0x08000000;
const layouts=[
    {entry:0xc0,pool:0x500,src:0x02002440,srcMirror:0x40000,dst:0x03001230,dstMirror:0x8000,down:false},
    {entry:0x144,pool:0x6a0,src:0x03002560,srcMirror:0x8000,dst:0x02003a80,dstMirror:0x40000,down:true}
];
const donor=[0x81e2,0x39bf,0x6782,0xd3c5];
const poison=0x4d18,undriven=0x00003ff0;

function fixture(s){
    const rom=Buffer.alloc(0x1000,0xff),labels={},branches=[];
    rom[0xb2]=0x96;
    const put=(a,v)=>rom.writeUInt32LE(v>>>0,a);
    let pc=s.entry,pool=s.pool;
    function emit(v){put(pc,v);pc+=4;}
    function lit(r,v){const d=pool-pc-8;assert(d>=0&&d<=4095);emit(0xe59f0000|r<<12|d);put(pool,v);pool+=4;}
    function word(rd,rn,d){emit(0xe5800000|rn<<16|rd<<12|d);}
    function half(rd,rn,d){assert(d>=0&&d<16);emit(0xe1c000b0|rn<<16|rd<<12|d);}
    function mark(n){labels[n]=pc;}
    function br(n,cc=14){branches.push([pc,n,cc]);emit(0);}
    function dma(ch,src,dst,cnt,control){
        lit(0,0x040000b0+ch*12);lit(1,src);word(1,0,0);
        lit(1,dst);word(1,0,4);lit(1,control*65536+cnt);word(1,0,8);
    }
    function fragment(n){
        const off=n?(s.down?6:2):0;
        dma(3,s.src+s.srcMirror*(1+n)+off,s.dst+s.dstMirror*(2-n)+(n?2:0),
            n?3:1,n&&s.down?0x8080:0x8000);
    }
    branches.push([0,"reset",14]);mark("reset");
    lit(0,s.src+s.srcMirror*3);
    for(const [i,v] of donor.entries()){lit(1,v);half(1,0,2*i);}
    lit(0,0x04000130);emit(0xe1d010b0);emit(0xe3110001);br("reverse",0);
    fragment(0);br("prefixSeen");mark("prefixSeen");fragment(1);br("copied");
    mark("reverse");fragment(1);br("suffixSeen");mark("suffixSeen");fragment(0);br("copied");
    mark("copied");
    // Change the last possible donor cells after completion: reading recent
    // RAM again cannot reproduce the expected retained DMA bus data.
    lit(0,s.src+s.srcMirror*4);lit(1,poison);
    for(let i=0;i<donor.length;i++)half(1,0,2*i);
    const out=s.dst+0x60+s.dstMirror*4;
    // The 32-bit insulated read checks both halves of the latch; the next
    // two 16-bit writes force the low and high destination lanes in turn.
    dma(3,undriven,out,1,0x8400);
    dma(3,undriven,out+4,2,0x8000);
    // A distinct channel with no prior valid read must not share DMA3's latch.
    dma(2,undriven,out+8,1,0x8400);
    br("done");mark("done");emit(0xe3a0705d);emit(0xef030000);mark("terminal");br("terminal");
    assert(pc<s.pool&&pool<=rom.length);
    for(const [at,n,cc] of branches)put(at,(cc<<28)|0x0a000000|(((labels[n]-at-8)>>2)&0xffffff));
    return {rom,labels};
}
function run(exe,args){
    const r=spawnSync(exe,args,{cwd:root,encoding:"utf8",maxBuffer:8*1024*1024});
    if(r.error)throw r.error;
    assert.equal(r.status,0,r.stdout+r.stderr);
}
const src=d=>fs.readdirSync(d).filter(f=>f.endsWith(".java")).map(f=>path.join(d,f));
const java=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin/java"):"java";
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"wram-dma-latch-"));
try{
    for(const s of layouts){
        const {rom,labels}=fixture(s),dir=fs.mkdtempSync(path.join(tmp,"case-")),
            cart=path.join(dir,"fixture.gba"),gen=path.join(dir,"gen"),classes=path.join(dir,"classes"),
            probe=path.join(dir,"WrLatch.java");
        fs.mkdirSync(classes);fs.writeFileSync(cart,rom);
        run(process.execPath,["tools/recompiler.js",cart,"128","--profile","tools/profile-empty.json","--java-dir",gen,"--no-cartridge"]);
        fs.unlinkSync(cart); // synthetic instructions and scalar constants are already translated
        const out=[donor[0],...(s.down?donor.slice(1).reverse():donor.slice(1))];
        fs.writeFileSync(probe,`
package com.gba2apk.game;
final class WrLatch {
    static void eq(int got,int want,String label){
        if(got!=want)throw new AssertionError(label+": "+Integer.toHexString(got)+" / "+Integer.toHexString(want));
    }
    public static void main(String[] args){
        if(!Program.NO_CARTRIDGE)throw new AssertionError("detached policy");
        for(boolean reverse:new boolean[]{false,true}){
            Game g=new Game(new byte[0]);g.keys(reverse?1:0);
            int dst=${s.dst},alias=dst+${s.dstMirror},src=${s.src},out=dst+0x60;
            int[] want={${out.join(",")}},seen={0,0};
            for(int i=-2;i<=8;i+=2)g.wh(dst+i,0xa55a);
            for(int i=-2;i<=12;i+=2)g.wh(out+i,0x6a97);
            g.blockObserver=key->{
                if(key==${B+labels.prefixSeen}||key==${B+labels.suffixSeen}){
                    eq(key,reverse?${B+labels.suffixSeen}:${B+labels.prefixSeen},"encoded order");
                    eq(seen[0]++,0,"first transfer boundary");
                    for(int i=0;i<4;i++)
                        eq(g.rh(alias+2*i),((i==0)!=reverse)?want[i]:0xa55a,"only first fragment "+i);
                }
                if(key==${B+labels.copied}){
                    eq(seen[1]++,0,"copy completion boundary");
                    for(int i=0;i<4;i++)eq(g.rh(alias+2*i),want[i],"copied physical lanes "+i);
                    eq(g.rh(0x040000de)&0x8000,0,"one-shot enable cleared");
                }
            };
            g.stepLogicFrame(2048);
            eq(seen[0],1,"first boundary");eq(seen[1],1,"completion boundary");
            eq(g.R[7],0x5d,"guest continuation");
            for(int i=0;i<4;i++)eq(g.rh(src+2*i),${poison},"live source after overwrite");
            for(int i=0;i<4;i++)eq(g.rh(dst+2*i),want[i],"retained physical image");
            eq(g.rh(dst-2),0xa55a,"image left canary");eq(g.rh(dst+8),0xa55a,"image right canary");
            int last=reverse?want[0]:want[3];
            eq(g.rw(out),last|(last<<16),"retained full DMA3 bus latch");
            eq(g.rh(out+4),last,"retained low DMA3 latch half");
            eq(g.rh(out+6),last,"retained high DMA3 latch half");
            eq(g.rw(out+8),0,"other DMA channel lacked a valid drive");
            eq(g.rh(out-2),0x6a97,"bus output left canary");
            eq(g.rh(out+12),0x6a97,"bus output right canary");
        }
    }
}`);
        run(java,["-Xmx260m","-XX:ActiveProcessorCount=1","-m","jdk.compiler/com.sun.tools.javac.Main",
            "-source","8","-target","8","-d",classes,...src(gen),...src(path.join(root,"java/src/com/gba2apk/game")),probe]);
        run(java,["-Xmx128m","-cp",classes,"com.gba2apk.game.WrLatch"]);
    }
    console.log("WRAM DMA3 latch: 4 detached guest runs; both fragment orders and mirror banks, full and halfword retained bus, independent DMA2");
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
