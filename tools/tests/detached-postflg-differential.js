"use strict";
// Post-BIOS-skip byte parity. No BIOS dump, commercial ROM, or sleep
// register stimulus. Provide a trusted mGBA libretro core to reproduce it.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
    path=require("node:path"),{spawnSync}=require("node:child_process");
const core=process.argv[2]&&path.resolve(process.argv[2]);
if(process.argv.length>3&&!(process.argv.length===4&&process.argv[3]==="--strict"))
    throw Error("usage: node detached-postflg-differential.js [/path/to/mgba_libretro.so]");
const root=path.resolve(__dirname,"../.."),java=process.env.JAVA_HOME?
    path.join(process.env.JAVA_HOME,"bin/java"):"java";
const first=0x1d7e42e8,last=0x7c592ab1,mailbox=0x02000400,
    writes=[null,255,0,2,1,128,164],observations=writes.length+2;
function fixture(thumb){
    // Larger than EWRAM: the little veneer must not be identified as multiboot.
    const rom=Buffer.alloc(0x40004);let pc=0xc0,pool=0x200;
    const w=(offset,word)=>rom.writeUInt32LE(word>>>0,offset),op=word=>{w(pc,word);pc+=4;};
    w(0,0xea00002e);rom[0xb2]=0x96;
    if(thumb){
        op(0xe59f3000);op(0xe12fff13);op(0x08000101);
        pc=0x100;pool=0x240;
        const t=word=>{rom.writeUInt16LE(word,pc);pc+=2;};
        const literal=(r,v)=>{t(0x4800|(r<<8)|((pool-((pc+4)&~3))>>>2));w(pool,v);pool+=4;};
        const snap=i=>t(0x600a|(i<<6));
        literal(0,0x04000300);literal(1,mailbox);literal(2,first);snap(0);
        for(const [i,value] of writes.entries()){
            if(value!==null){t(0x2200|value);t(0x7002);}
            t(0x7802);snap(i+1);
        }
        literal(2,last);snap(observations-1);t(0x2200);t(0xe7fe);
        return rom;
    }
    const lit=(r,v)=>{op(0xe59f0000|(r<<12)|(pool-pc-8));w(pool,v);pool+=4;};
    const snap=(i)=>op(0xe5812000|(4*i)); // STR r2,[r1,#mailbox lane]
    lit(0,0x04000300);lit(1,mailbox);
    lit(2,first);snap(0);
    for(const [i,value] of writes.entries()){
        if(value!==null){
            op(0xe3a02000|value); // MOV r2,#value
            op(0xe5c02000);       // STRB r2,[r0], never HALTCNT (+1)
        }
        op(0xe5d02000);           // LDRB r2,[r0]
        snap(i+1);
    }
    lit(2,last);snap(observations-1);op(0xe3a02000);op(0xeafffffe);
    return rom;
}
const oracleSource=String.raw`
# Use libretro's public callbacks and the guest's complete bounded mailbox.
import ctypes as c, sys, struct
from pathlib import Path
core=c.CDLL(sys.argv[1])
callbacks={
  "environment":(c.c_bool,[c.c_uint,c.c_void_p],lambda cmd,data:cmd==10),
  "video_refresh":(None,[c.c_void_p,c.c_uint,c.c_uint,c.c_size_t],lambda *_:None),
  "audio_sample":(None,[c.c_int16,c.c_int16],lambda *_:None),
  "audio_sample_batch":(c.c_size_t,[c.c_void_p,c.c_size_t],lambda _,n:n),
  "input_poll":(None,[],lambda:None),
  "input_state":(c.c_int16,[c.c_uint]*4,lambda *_:0),
}
keep=[]
for n,(result,args,fn) in callbacks.items():
    Sig=c.CFUNCTYPE(result,*args);cb=Sig(fn);keep.append(cb)
    setup=getattr(core,"retro_set_"+n);setup.argtypes=[Sig];setup(cb)
class Cart(c.Structure):
    _fields_=[("path",c.c_char_p),("data",c.c_void_p),("size",c.c_size_t),("meta",c.c_char_p)]
rom=Path(sys.argv[2]).read_bytes();blob=c.create_string_buffer(rom)
game=Cart(b"postflg.gba",c.addressof(blob),len(rom),None)
core.retro_load_game.argtypes=[c.POINTER(Cart)];core.retro_load_game.restype=c.c_bool
core.retro_serialize_size.restype=c.c_size_t
core.retro_serialize.argtypes=[c.c_void_p,c.c_size_t];core.retro_serialize.restype=c.c_bool
core.retro_init()
try:
    start,end,n=map(int,sys.argv[3:])
    assert core.retro_load_game(c.byref(game))
    try:
        for _ in range(4):core.retro_run()
        buf=c.create_string_buffer(core.retro_serialize_size())
        assert core.retro_serialize(buf,len(buf))
        data=buf.raw;left,right=struct.pack("<I",start),struct.pack("<I",end)
        offsets=[i for i in range(len(data)-4*n+1) if data.startswith(left,i) and
                 data.startswith(right,i+4*(n-1))]
        assert len(offsets)==1,f"exactly one complete guest mailbox, found {offsets}, markers {data.find(left)} {data.find(right)}"
        print(" ".join(f"{word:08x}" for word in struct.unpack_from(f"<{n}I",data,offsets[0])))
    finally:core.retro_unload_game()
finally:core.retro_deinit()
`;
const jvmSource=`
package com.gba2apk.game;
final class PostFlagProbe {
    public static void main(String[] args) {
        if(!Program.NO_CARTRIDGE)throw new AssertionError("detached only");
        Game g=new Game(new byte[0]);g.stepFrame(700000);
        for(int i=0;i<${observations};i++)
            System.out.printf("%s%08x",i==0?"":" ",g.rw(${mailbox}+4*i));
        System.out.println();
    }
}
`;
function run(cmd,args,cwd){
    const p=spawnSync(cmd,cmd===java?["-XX:-UsePerfData",...args]:args,{cwd,encoding:"utf8",timeout:30000});
    if(p.error)throw p.error;
    assert.equal(p.status,0,p.stdout+p.stderr);
    return p.stdout.trim();
}
function decode(line){
    assert.match(line,new RegExp(`^(?:[0-9a-f]{8} ){${observations-1}}[0-9a-f]{8}$`));
    const all=line.split(" ").map(x=>parseInt(x,16));
    assert.equal(all.shift(),first);assert.equal(all.pop(),last);
    return all;
}
for(const thumb of [false,true]){
    const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-postflg-byte-"));
    try{
        const file=path.join(tmp,"synthetic.gba"),gen=path.join(tmp,"gen"),classes=path.join(tmp,"classes"),
            driver=path.join(tmp,"PostFlagProbe.java");
        fs.mkdirSync(classes);fs.writeFileSync(file,fixture(thumb));fs.writeFileSync(driver,jvmSource);
        const expected=writes.map(()=>1);
        if(core){
            const oracle=decode(run("python3",["-c",oracleSource,core,file,first,last,observations],tmp));
            assert.deepEqual(oracle,expected,"skip-BIOS mGBA oracle");
        }
        run(process.execPath,["tools/recompiler.js",file,"96","--profile","tools/profile-empty.json",
            "--java-dir",gen,"--no-cartridge"],root);
        fs.unlinkSync(file);
        const sources=dir=>fs.readdirSync(dir).filter(n=>n.endsWith(".java")).map(n=>path.join(dir,n));
        run(java,["-Xmx300m","-XX:ActiveProcessorCount=1","-m","jdk.compiler/com.sun.tools.javac.Main",
            "-source","8","-target","8","-d",classes,...sources(gen),
            ...sources(path.join(root,"java/src/com/gba2apk/game")),driver],tmp);
        const actual=decode(run(java,["-Xmx96m","-cp",classes,"com.gba2apk.game.PostFlagProbe"],tmp));
        console.log((thumb?"Thumb":"ARM")+" guest POSTFLG: writes=[initial,"+writes.slice(1)+"] "+(core?"mGBA":"expected")+"="+expected+" detached Java="+actual);
        assert.deepEqual(actual,expected,"POSTFLG exact parity");
        console.log("PASS POSTFLG byte parity"+(core?" against mGBA":" (host; mGBA not run)")+"; no HALTCNT or physical BIOS claim");
    }finally{fs.rmSync(tmp,{recursive:true,force:true});}
}
