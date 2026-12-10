"use strict";
// Original guest instructions across all four DMA channels. The required
// results separate CNT_L zero from CNT_H readable bits and the transfer latch.
// Optional mGBA also observes SAD/DAD reads with intentional prefetch changes;
// Java remains opaque for those open-bus semantics rather than copying an
// emulator guess into production.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
    path=require("node:path"),{spawnSync}=require("node:child_process");
const root=path.resolve(__dirname,"../.."),java=process.env.JAVA_HOME?
    path.join(process.env.JAVA_HOME,"bin/java"):"java",oracle=process.argv[2]&&path.resolve(process.argv[2]);
if(process.argv.length>3)throw Error("usage: node detached-dma-count-readback.js [trusted-mGBA-libretro.so]");
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-dma-cnt-read-"));
const ROM=0x08000000, SINK=0x02000400, MARK=0x7c592ab1, CASES=8, COLS=24;
function run(cmd,args){
    const p=spawnSync(cmd,cmd===java?["-XX:-UsePerfData",...args]:args,{cwd:root,encoding:"utf8",timeout:65000});
    if(p.error)throw p.error;
    assert.equal(p.status,0,p.stdout+p.stderr);
    return p.stdout.trim();
}
function fixture(thumb,reloc){
    const rom=Buffer.alloc(0x40100),boot=reloc?0x220:0xc0,
        entry=reloc?(thumb?0x512:0x510):0x400,stride=0x280;
    const cases=[];
    let pc=boot, pool=0;
    const w=(a,v)=>rom.writeUInt32LE(v>>>0,a), h=(a,v)=>rom.writeUInt16LE(v,a);
    const op=v=>{if(thumb)h(pc,v);else w(pc,v);pc+=thumb?2:4;};
    const lit=(r,v)=>{
        const delta=pool-(thumb?((pc+4)&~3):(pc+8));
        assert.ok(delta>=0 && delta<=(thumb?1020:4095));
        op(thumb?0x4800|(r<<8)|(delta>>2):0xe59f0000|(r<<12)|delta);
        w(pool,v);pool+=4;
    };
    const mem=(read,size,reg,base,off)=>{
        if(thumb){
            const sizes=read?[0x7800,0x8800,0x6800]:[0x7000,0x8000,0x6000];
            const step=off>>>size;
            assert.equal(step<<size,off);assert.ok(step<32);
            op(sizes[size]|(step<<6)|(base<<3)|reg);
        }else{
            const generic=(read?0xe5900000:0xe5800000)|(size===0?0x400000:0);
            const half=(read?0xe1d000b0:0xe1c000b0)|((off&0xf0)<<4)|(off&15);
            op((size===1?half:generic|off)|(base<<16)|(reg<<12));
        }
    };
    const branch=dest=>{
        const off=dest-pc-(thumb?4:8);
        op(thumb?0xe000|((off>>1)&0x7ff):0xea000000|((off>>2)&0xffffff));
    };
    w(0,0xea000000|((boot-8)>>2));rom[0xb2]=0x96;
    w(pc,0xe321f0df);pc+=4; // System mode, IRQ/FIQ disabled. IF still records DMA completion.
    if(thumb){
        w(pc,0xe59f0000);w(pc+4,0xe12fff10);w(pc+8,ROM+entry+1);
    }else w(pc,0xea000000|((entry-pc-8)>>2));
    const snap=(from,size,to)=>{mem(true,size,1,0,from);mem(false,2,1,2,to);};
    const prefetch=[thumb?0x2633:0xe3a06033,thumb?0x2675:0xe3a06075];
    const snapWithPrefetch=(from,to,variant)=>{
        mem(true,1,1,0,from);
        op(thumb?0x46c0:0xe1a00000);
        op(prefetch[variant]);
        mem(false,2,1,2,to);
    };
    for(let id=0;id<CASES;id++){
        const channel=id&3,word=id>=4,count=2+((channel+reloc+word)&1),
            seed=0x102*(channel+1)+reloc+(word?0x40:0),control=0x4000|(word?0x400:0);
        const dst=(reloc?0x03001100:0x02001200)+id*0x40,src=(reloc?0x02001300:0x03001400)+id*0x40;
        const begin=entry+id*stride,next=begin+stride;
        pc=begin;pool=(next-0x80+3)&~3;
        const pattern=[0xbd281bfb,0xfdd7098a,0x81ae1562].map((v,j)=>(v^((id+1)<<(j*3)))>>>0);
        const guard=[0x12c3a087,0x95d7f123,0x4f6c8e21,0xa9bf0653,0x7ab5e849].map((v,j)=>(v^(id<<(j+1)))>>>0);
        const before=control|0x81f, after=control|0x1f;
        cases.push({channel,word,count,seed,control,before,after,src,dst,pattern,guard,prefetch});
        lit(2,SINK+id*COLS*4);
        lit(3,dst-4);lit(4,src);
        guard.forEach((v,i)=>{lit(1,v);mem(false,2,1,3,i*4);});
        pattern.forEach((v,i)=>{lit(1,v);mem(false,2,1,4,i*4);});
        lit(0,0x04000202);lit(1,0x3fff);mem(false,1,1,0,0); // Clear preceding case IRQ.
        lit(0,0x040000b0+channel*12);
        mem(false,2,4,0,0);lit(1,dst);mem(false,2,1,0,4);
        // A large count tests both low/high lanes but is never enabled.
        if(word){lit(1,(before<<16)|seed);mem(false,2,1,0,8);}
        else{
            lit(1,before&255);mem(false,0,1,0,10);
            lit(1,before>>>8);mem(false,0,1,0,11);
            lit(1,seed&255);mem(false,0,1,0,8);
            lit(1,seed>>>8);mem(false,0,1,0,9);
        }
        snap(8,0,0);snap(9,0,4);snap(8,1,8);snap(8,2,12);snap(10,1,16);
        snap(10,0,64);snap(11,0,68);
        for(let i=0;i<2;i++){
            snapWithPrefetch(0,80+4*i,i);
            snapWithPrefetch(4,88+4*i,i);
        }
        if(word){
            lit(1,((after|0x8000)<<16)|count);mem(false,2,1,0,8);
        }else{
            lit(1,count);mem(false,1,1,0,8);
            lit(1,after|0x8000);mem(false,1,1,0,10);
        }
        // The guest sees the immediate DMA completed before its next loads.
        snap(8,0,20);snap(9,0,24);snap(8,1,28);snap(8,2,32);snap(10,1,36);
        snap(10,0,72);snap(11,0,76);
        for(let i=0;i<5;i++){mem(true,2,1,3,i*4);mem(false,2,1,2,40+i*4);}
        lit(0,0x04000202);snap(0,1,60);
        branch(next);
        assert.ok(pc<=next-0x80 && pool<=next);
    }
    pc=entry+CASES*stride;pool=(pc+0x80)&~3;
    lit(2,SINK+CASES*COLS*4);lit(1,MARK);mem(false,2,1,2,0);
    op(thumb?0x2100:0xe3a01000); // avoid a duplicate completion word in serialized CPU registers
    op(thumb?0xdf03:0xef030000); // BIOS Stop terminates this finite computation
    branch(pc);
    return {rom,cases};
}
const sources=d=>fs.readdirSync(d).filter(n=>n.endsWith(".java")).map(n=>path.join(d,n));
const javaSource=`
package com.gba2apk.game;
final class DmaCountReadback {
    public static void main(String[] args){
        if(!Program.NO_CARTRIDGE)throw new AssertionError("requires detached code");
        Game g=new Game(new byte[0]);
        g.stepLogicFrame(20000);
        for(int i=0;i<${CASES*COLS+1};i++)System.out.printf("%08x ",g.rw(0x02000400+i*4));
    }
}`;
const oracleSource=String.raw`
# No mGBA internals: the guest writes its own EWRAM mailbox, found in a save state.
import ctypes as c, sys, struct
from pathlib import Path
core=c.CDLL(sys.argv[1])
callbacks={
  "environment": (c.c_bool,[c.c_uint,c.c_void_p],lambda cmd,data: cmd==10),
  "video_refresh": (None,[c.c_void_p,c.c_uint,c.c_uint,c.c_size_t],lambda *_:None),
  "audio_sample": (None,[c.c_int16,c.c_int16],lambda *_:None),
  "audio_sample_batch": (c.c_size_t,[c.c_void_p,c.c_size_t],lambda _,n:n),
  "input_poll": (None,[],lambda:None),
  "input_state": (c.c_int16,[c.c_uint]*4,lambda *_:0),
}
live=[]
for n,(r,args,f) in callbacks.items():
    signature=c.CFUNCTYPE(r,*args);fun=signature(f);live.append(fun)
    set_fn=getattr(core,"retro_set_"+n);set_fn.argtypes=[signature];set_fn(fun)
class Cart(c.Structure):
    _fields_=[("path",c.c_char_p),("data",c.c_void_p),("size",c.c_size_t),("meta",c.c_char_p)]
rom=Path(sys.argv[2]).read_bytes();blob=c.create_string_buffer(rom)
game=Cart(b"diagnostic.gba",c.addressof(blob),len(rom),None)
core.retro_load_game.argtypes=[c.POINTER(Cart)];core.retro_load_game.restype=c.c_bool
core.retro_serialize_size.restype=c.c_size_t
core.retro_serialize.argtypes=[c.c_void_p,c.c_size_t];core.retro_serialize.restype=c.c_bool
core.retro_init()
try:
    snapshots=int(sys.argv[3]); size=(snapshots-1)*4
    assert core.retro_load_game(c.byref(game))
    try:
        for _ in range(4):core.retro_run()
        buf=c.create_string_buffer(core.retro_serialize_size())
        assert core.retro_serialize(buf,len(buf))
        data=buf.raw;needle=struct.pack("<I",0x7c592ab1)
        off=data.find(needle)
        assert off>=size and data.find(needle,off+1)==-1,f"unique guest completion marker first={off} second={data.find(needle,off+1)}"
        print(" ".join(f"{n:08x}" for n in struct.unpack_from(f"<{snapshots}I",data,off-size)))
    finally:
        core.retro_unload_game()
finally:
    core.retro_deinit()
`;
function transferred({pattern,guard,word,count}){
    const from=Buffer.alloc(12),to=Buffer.alloc(20);
    pattern.forEach((v,i)=>from.writeUInt32LE(v,i*4));
    guard.forEach((v,i)=>to.writeUInt32LE(v,i*4));
    from.copy(to,4,0,count*(word?4:2));
    return Array.from({length:5},(_,i)=>to.readUInt32LE(i*4));
}
function expectedRead(c,kind){
    const mask=c.channel===3?0xffe0:0xf7e0;
    const before=c.before&(kind==="masked"?mask:0xffff), after=c.after&(kind==="masked"?mask:0xffff);
    return [0,0,0,(before<<16)>>>0,before,0,0,0,(after<<16)>>>0,after,
        before&255,before>>>8,after&255,after>>>8];
}
function check(words,c,label){
    assert.deepEqual(words.slice(10,16),[...transferred(c),1<<(8+c.channel)],label+" transfer/guards/IRQ");
    const got=[...words.slice(0,10),...words.slice(16,20)];
    for(const kind of ["masked","echoed"]){
        if(got.every((x,i)=>x===expectedRead(c,kind)[i]))return kind;
    }
    assert.fail(label+" unknown readback signature: "+got.map(n=>n.toString(16)).join(" "));
}
function decode(s){
    assert.match(s,new RegExp(`^(?:[0-9a-f]{8} ){${CASES*COLS}}[0-9a-f]{8}$`),"complete guest snapshot");
    const w=s.split(" ").map(n=>parseInt(n,16));
    assert.equal(w.pop(),MARK);
    return Array.from({length:CASES},(_,i)=>w.slice(i*COLS,(i+1)*COLS));
}
function openBusKind(words,c){
    const values=words.slice(20), echo=[c.src&65535,c.src&65535,c.dst&65535,c.dst&65535];
    const driven=c.prefetch.map(v=>v&65535), expected=[...driven,...driven];
    for(const [kind,model] of [["prefetch",expected],["echoed",echo],["zero",[0,0,0,0]]])
        if(values.every((v,i)=>v===model[i]))return kind;
    return "unclassified";
}
try{
    const counts={masked:0,echoed:0}, busObservations={prefetch:0,echoed:0,zero:0,unclassified:0}, probe=path.join(tmp,"DmaCountReadback.java");
    fs.writeFileSync(probe,javaSource);
    for(const thumb of [false,true])for(const relocation of [false,true]){
        const d=fs.mkdtempSync(path.join(tmp,"case-")),cart=path.join(d,"guest.gba"),
            gen=path.join(d,"generated"),out=path.join(d,"out"),f=fixture(thumb,relocation);
        fs.mkdirSync(out);fs.writeFileSync(cart,f.rom);
        const native=oracle?decode(run("python3",["-c",oracleSource,oracle,cart,String(CASES*COLS+1)])):null;
        run(process.execPath,["tools/recompiler.js",cart,"320","--profile","tools/profile-empty.json",
            "--java-dir",gen,"--no-cartridge"]);
        fs.unlinkSync(cart);
        run(java,["-Xmx320m","-XX:ActiveProcessorCount=1","-m","jdk.compiler/com.sun.tools.javac.Main","-source","8","-target","8",
            "-d",out,...sources(gen),...sources(path.join(root,"java/src/com/gba2apk/game")),probe]);
        const actual=decode(run(java,["-Xmx120m","-cp",out,"com.gba2apk.game.DmaCountReadback"]));
        for(const [i,c] of f.cases.entries()){
            const label=`${thumb?"Thumb":"ARM"} layout=${+relocation} chan=${c.channel} width=${c.word?32:16}`;
            counts[check(actual[i],c,"Java "+label)]++;
            busObservations[openBusKind(actual[i],c)]++;
            if(native){
                assert.equal(check(native[i],c,"mGBA "+label),"masked");
                assert.equal(openBusKind(native[i],c),"prefetch","mGBA "+label+" SAD/DAD");
            }
        }
    }
    // Refuse injected result corruption on count, an unrelated guard, and IF.
    const c=fixture(false,false).cases[0], obs=expectedRead(c,"masked"),
        row=[...obs.slice(0,10),...transferred(c),256,...obs.slice(10),0,0,0,0];
    for(const column of [0,10,15]){
        const bad=row.slice();bad[column]^=0x80;
        assert.throws(()=>check(bad,c,"corrupted control"));
    }
    assert.deepEqual(counts,{masked:CASES*4,echoed:0},"CNT_L reads zero and CNT_H masks unused bits");
    console.log(`DMA CNT_L/CNT_H: ${counts.masked} masked, ${counts.echoed} echoed rows; all 32 transfer/guard/IRQ controls passed`);
    console.log("Open-bus diagnostic only (no SAD/DAD behavior change): "+JSON.stringify(busObservations));
    if(oracle)console.log("mGBA reference: 32 zero-count/masked-control rows and 32 prefetch-sensitive SAD/DAD rows (not hardware)");
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
