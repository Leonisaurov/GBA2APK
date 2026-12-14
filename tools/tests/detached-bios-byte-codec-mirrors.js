"use strict";
// Real detached ARM/Thumb guests exercise mirrored WRAM for byte-wide LZ77 and RLE.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
    path=require("node:path"),{spawnSync}=require("node:child_process");
const root=path.resolve(__dirname,"../.."), java=process.env.JAVA_HOME?
    path.join(process.env.JAVA_HOME,"bin/java"):"java";
const oracle=process.argv[2]&&path.resolve(process.argv[2]);
if(!oracle||process.argv.length!==3)
    throw Error("usage: node detached-bios-byte-codec-mirrors.js trusted-mGBA-libretro.so");
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-mirrored-byte-codec-"));
const base=0x08000000,sink=0x02000940,mark=0x345ecb91;
const cases=[];
for(const bank of [2,3])for(const [sm,dm] of [[1,0],[0,2],[3,4]]){
    cases.push({bank,sm,dm,kind:"lz-literal-live"});
    cases.push({bank,sm,dm,kind:"rle-control-live"});
}
for(const bank of [2,3]){
    cases.push({bank,sm:2,dm:4,kind:"lz-backref"});
    cases.push({bank,sm:1,dm:3,kind:"rle-pad"});
}
const observations=11;
function run(cmd,args){
    const p=spawnSync(cmd,args,{cwd:root,encoding:"utf8",timeout:65000});
    if(p.error)throw p.error;
    assert.equal(p.status,0,p.stdout+p.stderr);return p.stdout.trim();
}
function fixture(thumb,layout){
    const rom=Buffer.alloc(0x8000), boot=layout?0x1c0:0xc0,
        entry=layout?(thumb?0x512:0x510):0x400, step=0x200;
    const [io,val,out]=layout?[7,6,5]:[5,6,4];
    const w=(at,v)=>rom.writeUInt32LE(v>>>0,at);
    let pc=entry,pool=entry+0xa0;
    function op(v){if(thumb)rom.writeUInt16LE(v,pc);else w(pc,v);pc+=thumb?2:4;}
    function lit(r,v){
        const d=pool-(thumb?((pc+4)&~3):pc+8);
        assert.ok(d>=0 && d<=1020);
        op(thumb?0x4800|(r<<8)|(d>>>2):0xe59f0000|(r<<12)|d);
        w(pool,v);pool+=4;
    }
    function mem(load,size,rd,rn,off){
        if(thumb){
            assert.ok(off>=0 && (off>>size)<32);
            op((load?[0x7800,0x8800,0x6800]:[0x7000,0x8000,0x6000])[size]|
                ((off>>size)<<6)|(rn<<3)|rd);
        }else{
            const u=off>=0?0x800000:0, n=Math.abs(off);
            const code=size===1?(load?0xe15000b0:0xe14000b0)|((n&0xf0)<<4)|(n&15):
                (load?0xe5100000:0xe5000000)|(size===0?0x400000:0)|n;
            op(code|u|(rn<<16)|(rd<<12));
        }
    }
    const branch=dest=>op(thumb?0xe000|(((dest-pc-4)>>1)&0x7ff):
        0xea000000|(((dest-pc-8)>>2)&0xffffff));
    w(0,0xea000000|((boot-8)>>2));rom[0xb2]=0x96;
    w(boot,0xe321f0df); // Disable asynchronous CPU IRQ.
    if(thumb){w(boot+4,0xe59f0000);w(boot+8,0xe12fff10);w(boot+12,base+entry+1);}
    else w(boot+4,0xea000000|((entry-boot-12)>>2));
    const expected=[];
    const mirror=(bank,id)=>bank*0x1000000+id*(bank===2?0x40000:0x8000);
    for(const [i,{bank,sm,dm,kind}] of cases.entries()){
        const begin=entry+i*step;
        pc=begin;pool=(begin+0x150+3)&~3;
        lit(out,sink+i*observations*4);
        const off=0x2400+i*0x20, src=mirror(bank,sm)+off;
        const live=kind.endsWith("-live"), nativeLz=kind.startsWith("lz-");
        const dst=mirror(live?bank:5-bank,dm)+(live?off+6:off+13);
        const raw=kind==="lz-literal-live"?[0,0xe7,0x25,0xbc]:
            kind==="lz-backref"?[0x40,0xa1,0x10,0]:
            kind==="rle-control-live"?[0x80,0x80,1,0x35,0x6a]:[0x80,0x6b];
        const data=kind==="lz-literal-live"?[0xe7,0xe7,0xe7]:
            kind==="lz-backref"?[0xa1,0xa1,0xa1,0xa1,0xa1]:
            kind==="rle-control-live"?[0x80,0x80,0x80,0x80,0x80,0,0,0]:[0x6b,0x6b,0x6b,0];
        const consumed=kind==="rle-control-live"?4:raw.length;
        const size=nativeLz?data.length:kind==="rle-control-live"?5:3;
        function store(a,width,v){lit(io,a);lit(val,v);mem(false,width,val,io,0);}
        for(let j=0;j<8;j++)store(dst+j,0,0x9d);
        store(src,2,(size<<8)|(nativeLz?0x10:0x30));
        for(let j=0;j<raw.length;j++)store(src+4+j,0,raw[j]);
        lit(0,src);lit(1,dst);lit(2,0xe734a861);lit(3,0x73d9564b);
        const swi=nativeLz?0x11:0x14;
        op(thumb?0xdf00|swi:0xef000000|(swi<<16));
        for(let r=0;r<3;r++)mem(false,2,r,out,r*4);
        for(let j=0;j<8;j++){
            lit(io,dst+j);mem(true,0,val,io,0);mem(false,2,val,out,(3+j)*4);
        }
        expected.push([src+4+consumed,dst+data.length,0xe734a861,
            ...data,...new Array(8-data.length).fill(0x9d)]);
        branch(begin+step);
        assert.ok(pc<begin+0x150&&pool<=begin+step);
    }
    pc=entry+cases.length*step;pool=(pc+0x30+3)&~3;
    lit(out,sink+cases.length*observations*4);lit(val,mark);mem(false,2,val,out,0);
    op(thumb?0x2000|(val<<8):0xe3a00000|(val<<12));
    op(thumb?0xdf03:0xef030000);branch(pc);
    return {rom,expected};
}
const probe=`package com.gba2apk.game;
final class ByteCodecMirrors {
    public static void main(String[] args) {
        if(!Program.NO_CARTRIDGE)throw new AssertionError("not detached");
        Game g=new Game(new byte[0]);g.stepLogicFrame(25000);
        for(int i=0;i<${cases.length*observations+1};i++)System.out.printf("%08x ",g.rw(0x02000940+i*4));
        for(int service:new int[]{0x11,0x14}){
            int source=0x02043000,target=0x020bfffe;
            reject(service,source,target,true); // Output crosses physical EWRAM mirror.
            reject(service,0x0300ff00,source,false); // BIOS stack through alias.
            reject(service,source+1,target-0x20,false); // Unaligned source header.
            reject(service,0x0207fffc,source,false); // Header only before source window boundary.
        }
    }
    static void reject(int service,int source,int target,boolean writePayload){
        Game g=new Game(new byte[0]);
        if((source&3)==0){
            g.ww(source,0x400|(service==0x11?0x10:0x30));
            if(writePayload)g.ww(source+4,0x6878e300);
        }
        g.R[0]=source;g.R[1]=target;g.R[2]=0xaa;
        byte[] e=g.ewram.clone(),i=g.iwram.clone();
        try{g.swi(service<<16,0x08000400);throw new AssertionError("invalid span accepted");}
        catch(IllegalStateException expected){
            if(g.R[0]!=source||g.R[1]!=target||g.R[2]!=0xaa||
               !java.util.Arrays.equals(e,g.ewram)||!java.util.Arrays.equals(i,g.iwram))
                throw new AssertionError("invalid span mutated state",expected);
        }
    }
}`;
const python=String.raw`
from pathlib import Path
import runpy,struct,sys
capture=runpy.run_path(sys.argv[1])["snapshot"]
state=capture(Path(sys.argv[2]),Path(sys.argv[3]).read_bytes())
count=int(sys.argv[4])
marker=struct.pack("<I",0x345ecb91)
pos=state.find(marker)
assert pos>=count*4 and state.find(marker,pos+1)==-1
print(" ".join("%08x"%n for n in struct.unpack_from(f"<{count+1}I",state,pos-count*4)))
`;
const sources=d=>fs.readdirSync(d).filter(n=>n.endsWith(".java")).map(n=>path.join(d,n));
function decode(s){
    assert.match(s,/^(?:[0-9a-f]{8} )*[0-9a-f]{8}$/);
    const words=s.split(" ").map(v=>parseInt(v,16));
    assert.equal(words.pop(),mark,"guest completion");
    assert.equal(words.length,cases.length*observations);
    return cases.map((_,i)=>words.slice(i*observations,(i+1)*observations));
}
try {

    const p=path.join(tmp,"ByteCodecMirrors.java");
    fs.writeFileSync(p,probe);
    for(const layout of [0,1])for(const thumb of [false,true]){
        const d=fs.mkdtempSync(path.join(tmp,"guest-")),cart=path.join(d,"guest.gba"),
            gen=path.join(d,"generated"), classes=path.join(d,"classes"),f=fixture(thumb,layout);
        const label=`${thumb?"Thumb":"ARM"} layout=${layout}`;
        fs.mkdirSync(classes);fs.writeFileSync(cart,f.rom);
        {
            const reference=run("python3",["-c",python,"tools/tests/dma-writeonly-openbus-oracle.py",
                oracle,cart,String(cases.length*observations)]);
            assert.deepEqual(decode(reference),f.expected,"mGBA "+label);
            console.log("mGBA matches: "+label);
        }
        run(process.execPath,["tools/recompiler.js",cart,"320","--profile","tools/profile-empty.json",
            "--java-dir",gen,"--no-cartridge","--audit",path.join(d,"report.json")]);
        fs.unlinkSync(cart);
        run(java,["-XX:-UsePerfData","-Xmx320m","-XX:ActiveProcessorCount=1",
            "-m","jdk.compiler/com.sun.tools.javac.Main","-source","8","-target","8","-d",classes,
            ...sources(gen),...sources(path.join(root,"java/src/com/gba2apk/game")),p]);
        const sdk=process.env.GBA2APK_TEST_ANDROID_JAR;
        if(sdk&&sram32&&label==="ARM layout=0"){
            run(java,["-XX:-UsePerfData","-Xmx320m","-XX:ActiveProcessorCount=1",
                "-m","jdk.compiler/com.sun.tools.javac.Main","-source","8","-target","8",
                "-cp",[classes,path.resolve(sdk)].join(path.delimiter),"-d",classes,
                ...sources(path.join(root,"java/android/com/gba2apk/game"))]);
            console.log("Android front end compiles with the SRAM32 detached program.");
        }
        const actual=decode(run(java,["-XX:-UsePerfData","-Xmx120m","-cp",classes,
            "com.gba2apk.game.ByteCodecMirrors"]));
        for(const [i,expected] of f.expected.entries())
            assert.deepEqual(actual[i],expected,`${label}, case ${JSON.stringify(cases[i])}`);
    }
    console.log(`PASS ${cases.length*4} ARM/Thumb mirrored WRAM codecs and ${cases.length*observations*4} observations, 32 invalid span controls.`);
} finally { fs.rmSync(tmp,{recursive:true,force:true}); }
