"use strict";
// Original guest ARM configures DMA3 twice. Java only supplies input and observes.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
    path=require("node:path"),{spawnSync}=require("node:child_process");
const root=process.env.GBA_FRAGMENTED_TEST_ROOT||path.resolve(__dirname,"../..");
const B=0x08000000;
const layouts=[
    {start:0xc0,pool:0x400,prefix:0x590,suffix:0x642,ram:0x03001234,mirror:0x8000},
    {start:0x140,pool:0x4a0,prefix:0x746,suffix:0x602,ram:0x02003018,mirror:0x40000}
];
const payload=[0xf000,0xf802,0x255d,0x4730,0x2449,0x4770];
// BL +4 jumps to +8, writes r4 then returns to +4, which writes r5 and BX r6.
const image=Buffer.alloc(payload.length*2);
payload.forEach((w,i)=>image.writeUInt16LE(w,i*2));
function fixture(s,kind,ramDonors=false,cut=2){
    assert(Number.isInteger(cut)&&cut>0&&cut<image.length&&cut%2===0);
    const rom=Buffer.alloc(0x900,0xff);rom[0xb2]=0x96;
    const put=(at,v)=>rom.writeUInt32LE(v>>>0,at);
    let pc=s.start,pool=s.pool;
    const labels={},edges=[[0,"entry",14]];
    // Companion fixture seeds independent WRAM sources with original guest
    // stores, so no-ROM execution can isolate the missing dispatch from ROM data.
    const donor={prefix:ramDonors?0x02007000:B+s.prefix,suffix:ramDonors?0x02007122:B+s.suffix};
    function emit(v){put(pc,v);pc+=4;}
    function lit(r,v){const d=pool-pc-8;assert(d>=0&&d<4096);emit(0xe59f0000|r<<12|d);put(pool,v);pool+=4;}
    function branch(to,cond=14){edges.push([pc,to,cond]);emit(0);}
    function mark(name){labels[name]=pc;}
    function split(name){branch(name);mark(name);}
    function dma(which){
        // Different mirrors are intentional: both paths refer to the same physical bytes.
        lit(0,0x040000d4);lit(1,donor[which]);emit(0xe5801000);
        const off=which==="prefix"?0:cut;
        lit(1,s.ram+s.mirror*(off?2:1)+off);emit(0xe5801004);
        lit(1,0x80000000+(off?image.length-cut:cut)/2);emit(0xe5801008); // count + immediate 16-bit enable
    }
    mark("entry");
    if(ramDonors){
        lit(0,donor.prefix);
        for(let off=0;off<cut;off+=2){lit(1,payload[off/2]);emit(0xe1c010b0|off);}
        lit(0,donor.suffix);
        for(let off=cut;off<image.length;off+=2){lit(1,payload[off/2]);emit(0xe1c010b0|(off-cut));}
    }
    lit(0,0x04000130);
    emit(0xe1d010b0);emit(0xe3110001);branch("reverse",0); // A pressed goes suffix first.
    dma("prefix");split("prefixSeen");dma("suffix");branch("join");
    mark("reverse");
    if(kind!=="missing") dma("suffix");
    split("suffixSeen");
    dma("prefix");branch("join");
    mark("join");
    if(kind==="overwrite"){
        lit(0,s.ram+2*s.mirror+3);emit(0xe3a01000);emit(0xe5c01000); // change upper byte of BL second half.
    }
    const retSlot=pool;lit(6,0);
    lit(0,s.ram|1);emit(0xe12fff10);
    mark("returned");branch("returned");put(retSlot,B+labels.returned);
    for(const [from,to,cond] of edges)put(from,cond<<28|0x0a000000|((labels[to]-from-8)>>2)&0xffffff);
    assert(pc<s.pool&&pool<=Math.min(s.prefix,s.suffix));
    image.copy(rom,s.prefix,0,cut);image.copy(rom,s.suffix,cut);
    return {rom,labels,donor};
}
function run(exe,args){
    const r=spawnSync(exe,args,{cwd:root,encoding:"utf8",maxBuffer:8*1024*1024});
    if(r.error)throw r.error;
    assert.equal(r.status,0,r.stdout+r.stderr);
}
function src(d){return fs.readdirSync(d).filter(f=>f.endsWith(".java")).map(f=>path.join(d,f));}
function verify(s,kind,mode,tmp){
    const detached=mode!=="attached",ramDonors=mode==="detached-ram";
    const {rom,labels}=fixture(s,kind,ramDonors),dir=fs.mkdtempSync(path.join(tmp,"run-")),cart=path.join(dir,"input.gba"),
        gen=path.join(dir,"gen"),classes=path.join(dir,"classes"),probe=path.join(dir,"FragmentedProbe.java");
    fs.mkdirSync(classes);fs.writeFileSync(cart,rom);
    run(process.execPath,["tools/recompiler.js",cart,"256","--profile","tools/profile-empty.json",
        "--java-dir",gen,...(detached?["--no-cartridge"]:[]),...(mode==="typed-detached-rom"?["--typed-crt"]:[])]);
    if(detached)fs.unlinkSync(cart);
    fs.writeFileSync(probe,`
package com.gba2apk.game;
import java.nio.file.*;
final class FragmentedProbe {
    static void eq(int a,int b,String what){if(a!=b)throw new AssertionError(what+": "+Integer.toHexString(a)+" != "+Integer.toHexString(b));}
    public static void main(String[] args)throws Exception{
        if(Program.NO_CARTRIDGE!=${detached})throw new AssertionError("wrong cartridge mode");
        byte[] rom=${detached?"new byte[0]":"Files.readAllBytes(Paths.get(args[0]))"};
        for(int reverse=0;reverse<2;reverse++){
            final boolean rev=reverse==1;
            Game g=new Game(rom);g.keys(reverse);
            final int base=${s.ram}, alias=base+${s.mirror};
            final int[] expected={${Array.from(image).join(",")}}, seen={0,0};
            for(int i=-1;i<=expected.length;i++)g.wb(base+i,0xa5);
            g.blockObserver=key->{
                if(key==${B+labels.prefixSeen}||key==${B+labels.suffixSeen}){
                    eq(key,rev?${B+labels.suffixSeen}:${B+labels.prefixSeen},"guest selected DMA order");
                    eq(seen[0]++,0,"first barrier");
                    for(int i=0;i<expected.length;i++){
                        boolean written=rev?i>=2&&!${kind==="missing"}:i<2;
                        eq(g.rb(base+i),written?expected[i]:0xa5,"first DMA physical byte "+i);
                    }
                }
                if(key==(base|1)){
                    eq(seen[1]++,0,"one launch attempt");
                    eq(g.CPSR&0x20,0x20,"BX entered Thumb mode");
                    for(int i=0;i<expected.length;i++){
                        int want=rev&&${kind==="missing"}&&i>=2?0xa5:
                            ${kind==="overwrite"}&&i==3?0:expected[i];
                        eq(g.rb(base+i),want,"physical byte "+i);
                        eq(g.rb(alias+i),want,"mirrored byte "+i);
                    }
                }
            };
            String refusal="";
            try{g.stepLogicFrame(70000);}catch(IllegalStateException e){refusal=e.getMessage();}
            if(${detached&&!ramDonors}){
                int first=rev?${B+s.suffix}:${B+s.prefix};
                if(!refusal.startsWith("lectura de cartucho no traducida: 0x"+Integer.toHexString(first)+" "))
                    throw new AssertionError("wrong detached refusal: "+refusal);
                eq(seen[0]+seen[1],0,"detached stopped before first completed DMA");
                for(int i=0;i<expected.length;i++)eq(g.rb(base+i),0xa5,"detached did not install byte");
            }else{
                if(!refusal.startsWith("bloque sin traducir PC="+Integer.toHexString(base)+" modo=Thumb "))
                    throw new AssertionError("wrong launch refusal: "+refusal);
                eq(seen[0]+seen[1],2,"DMA observation and Thumb entry");
                eq(g.R[15],base,"stopped at fragmented Thumb BL");
            }
            eq(g.rb(base-1),0xa5,"left guard");eq(g.rb(base+expected.length),0xa5,"right guard");
            eq(g.R[4],0,"callee marker unreachable");eq(g.R[5],0,"return marker unreachable");
        }
    }
}
`);
    const java=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin/java"):"java";
    run(java,["-Xmx260m","-XX:ActiveProcessorCount=1","-m","jdk.compiler/com.sun.tools.javac.Main",
        "-source","8","-target","8","-d",classes,...src(gen),...src(path.join(root,"java/src/com/gba2apk/game")),probe]);
    run(java,["-Xmx96m","-cp",classes,"com.gba2apk.game.FragmentedProbe",cart]);
}
if(require.main===module){
    const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"fragmented-wram-live-"));
    try{
        for(const s of layouts){
            for(const kind of ["complete","missing","overwrite"])verify(s,kind,"attached",tmp);
            verify(s,"complete","detached-ram",tmp);
            verify(s,"complete","detached-rom",tmp);
            verify(s,"complete","typed-detached-rom",tmp);
        }
        console.log("Fragmented WRAM: 12 attached and 4 detached guest DMA observations, 8 exact ROM-backed-source refusals; no RAM execution admitted");
    }finally{if(!process.env.GBA_FRAGMENTED_KEEP)fs.rmSync(tmp,{recursive:true,force:true});else console.error(tmp);}
}
module.exports={fixture,layouts};
