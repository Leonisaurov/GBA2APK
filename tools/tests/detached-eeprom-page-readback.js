"use strict";
// Recover an authored EEPROM page and an untouched page through independent
// DMA3 transactions. The payload reaches these buffers only via guest serial
// requests after program completion. No original game data or mapper profile.
// Oracle used for the proof: unmodified mGBA 26b7884 (HLE, libretro).
// Not a timing, EEPROM electrical, or save-reload compatibility claim.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
    path=require("node:path"),{spawnSync}=require("node:child_process");
const root=path.resolve(__dirname,"../.."), java=process.env.JAVA_HOME?
    path.join(process.env.JAVA_HOME,"bin/java"):"java";
const oracle=process.argv[2]&&path.resolve(process.argv[2]);
if(!oracle||process.argv.length!==3)
    throw Error("usage: node detached-eeprom-page-readback.js trusted-mGBA-libretro.so");
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-eeprom-read-"));
const base=0x08000000,sink=0x02000940,mark=0x345ecb91;
const observations=5, ports=[0x40,0xe0], edge=0x47b8;
const responseWords=70; // two guards flank the 68 serial halfwords
const payload=[0xa1,0x5d,0x6a,0xe7,0x51,0x37,0xc5,0xd8];
function run(cmd,args){
    const p=spawnSync(cmd,args,{cwd:root,encoding:"utf8",timeout:65000});
    if(p.error)throw p.error;
    assert.equal(p.status,0,p.stdout+p.stderr);return p.stdout.trim();
}
function fixture(thumb,layout,addrBits,mutant){
    const rom=Buffer.alloc(0x8000), boot=layout?0x1c0:0xc0,
        entry=layout?(thumb?0x512:0x510):0x400;
    const [io,val,out]=layout?[7,6,5]:[5,6,4];
    const w=(at,v)=>rom.writeUInt32LE(v>>>0,at);
    let pc=entry,pool=(entry+(thumb?0x3c3:0x803))&~3;
    function op(v){if(thumb)rom.writeUInt16LE(v,pc);else w(pc,v);pc+=thumb?2:4;}
    function lit(r,v){
        const d=pool-(thumb?((pc+4)&~3):pc+8);
        assert.ok(d>=0 && d<=(thumb?1020:4095));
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
    function store(offset,width,v){
        lit(io,0x04000000+offset);lit(val,v);mem(false,width,val,io,0);
    }
    function capture(index,offset){
        lit(io,0x04000000+offset);mem(true,1,val,io,0);
        mem(false,2,val,out,index*4);
    }
    function untilLine(y){
        lit(io,0x04000006);
        const again=pc;
        mem(true,1,val,io,0);
        op(thumb?0x2800|(val<<8)|y:0xe3500000|(val<<16)|y);
        op(thumb?0xd100|(((again-pc-4)>>1)&255):0x1a000000|(((again-pc-8)>>2)&0xffffff));
    }
    lit(out,sink);
    untilLine(0);
    const port=0x0dffff00,buffer=layout?0x03002000:0x02002000;
    const page=layout?(addrBits===6?63:1023):(addrBits===6?17:759);
    const raw=[1,0], bits=(word,n)=>{for(let b=n-1;b>=0;b--)raw.push((word>>>b)&1);};
    bits(page,addrBits);for(const b of payload)bits(b,8);raw.push(0);
    function writeBits(stream){
        for(let i=0;i<stream.length;i++){
            if(i%24===0)lit(io,buffer+i*2);
            op(thumb?0x2000|(val<<8)|stream[i]:0xe3a00000|(val<<12)|stream[i]);
            mem(false,1,val,io,(i%24)*2);
        }
    }
    writeBits(raw);
    store(0x202,1,0x3fff);store(0xd4,2,buffer);store(0xd8,2,port);
    store(0xdc,2,0xc0400000|raw.length);
    // Compare only broad busy/ready windows, not the completion cycle.
    function poll(index){
        lit(io,port);mem(true,1,val,io,0);mem(false,2,val,out,index*4);
    }
    poll(0);untilLine(51);poll(1);untilLine(152);poll(2);
    capture(3,0x202);capture(4,0xde);
    const target=(page^1)&((1<<addrBits)-1);
    const order=layout?[target,page]:[page,target];
    // One opcode's immediate bit redirects just the programmed-page read.
    // The program command, second read, guards, and all timing are unchanged.
    if(mutant)order[layout?1:0]^=1;
    order.forEach((requested,i)=>{
        const request=[1,1,...Array.from({length:addrBits},(_,n)=>
            (requested>>>(addrBits-n-1))&1),0];
        writeBits(request);
        const response=sink+ports[i];
        store(0xd4,2,buffer);store(0xd8,2,port);store(0xdc,2,0x80400000|request.length);
        lit(io,response-2);lit(val,edge);mem(false,1,val,io,0);
        lit(io,response+136);mem(false,1,val,io,0);
        store(0xd4,2,port);store(0xd8,2,response);store(0xdc,2,0x81000000|68);
    });
    lit(val,mark);mem(false,2,val,out,observations*4);
    assert.ok(pc<entry+(thumb?0x3c0:0x800)&&pool<=rom.length, "code overflows literal pool");
    op(thumb?0x2000|(val<<8):0xe3a00000|(val<<12));
    op(thumb?0xdf03:0xef030000);branch(pc);
    rom.write("EEPROM_V120",0x7000,"ascii");
    const wanted=order.map(p=>p===page?payload:new Array(8).fill(255));
    const response=wanted.map(bytes=>[edge,0,0,0,0,...bytes.flatMap(v=>
        Array.from({length:8},(_,i)=>(v>>>(7-i))&1)),edge]);
    return {rom,page,expected:[0,0,1,0x800,0x4040],response};
}
const probe=`package com.gba2apk.game;
final class EepromPageReadback {
    public static void main(String[] args) {
        if(!Program.NO_CARTRIDGE||Program.SAVE_KIND!=3)throw new AssertionError("not detached EEPROM");
        Game g=new Game(new byte[0]);
        for(int i=0;i<8&&g.rw(0x02000940+${observations*4})!=${mark};i++)
            g.stepLogicFrame(200000);
        byte[] stored=g.save();
        boolean small=args[0].equals("6");
        int expectedSize=small?512:8192, first=8*Integer.parseInt(args[1]);
        int[] payload={${payload.join(",")}};
        if(stored.length!=expectedSize)throw new AssertionError("geometry");
        for(int i=0;i<stored.length;i++){
            int want=i>=first&&i<first+8?payload[i-first]:255;
            if((stored[i]&255)!=want)throw new AssertionError("persistent bytes");
        }
        for(int i=0;i<${observations+1};i++)System.out.printf("%08x ",g.rw(0x02000940+i*4));
        for(int start:new int[]{${ports.join(",")}})for(int i=-1;i<69;i++)
            System.out.printf("%08x ",g.rh(0x02000940+start+i*2));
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
start=pos-count*4
words=list(struct.unpack_from(f"<{count+1}I",state,start))
for offset in [int(s) for s in sys.argv[5:]]:
    words.extend(struct.unpack_from("<70H",state,start+offset-2))
print(" ".join("%08x"%n for n in words))
`;
const sources=d=>fs.readdirSync(d).filter(n=>n.endsWith(".java")).map(n=>path.join(d,n));
function decode(s){
    assert.match(s,/^(?:[0-9a-f]{8} )*[0-9a-f]{8}$/);
    const words=s.split(" ").map(v=>parseInt(v,16));
    assert.equal(words.length,observations+1+2*responseWords);
    assert.equal(words[observations],mark,"guest completion");
    return {registers:words.slice(0,observations),
        response:[words.slice(observations+1,observations+1+responseWords),words.slice(-responseWords)]};
}
try {
    const p=path.join(tmp,"EepromPageReadback.java");
    fs.writeFileSync(p,probe);
    let cases=0,mutants=0;
    for(const layout of [0,1])for(const thumb of [false,true])for(const bits of [6,14])
    for(const mutant of (!layout&&bits===14?[false,true]:[false])){
        const d=fs.mkdtempSync(path.join(tmp,"guest-")),cart=path.join(d,"guest.gba"),
            gen=path.join(d,"generated"), classes=path.join(d,"classes"),f=fixture(thumb,layout,bits,mutant);
        const label=`${thumb?"Thumb":"ARM"} layout=${layout} address bits=${bits}${mutant?" changed request":""}`;
        if(mutant){
            const normal=fixture(thumb,layout,bits,false);
            const changed=f.rom.reduce((n,v,i)=>n+(v===normal.rom[i]?0:1),0);
            assert.equal(changed,1,"only one raw guest opcode byte must change");
            assert.notDeepEqual(f.response[0],normal.response[0],"redirect must alter payload");
            assert.deepEqual(f.response[1],normal.response[1],"other page is a control");
            assert.deepEqual(f.response[0],f.response[1],"redirect visits the erased page twice");
        }
        fs.mkdirSync(classes);fs.writeFileSync(cart,f.rom);
        {
            const reference=run("python3",["-c",python,"tools/tests/dma-writeonly-openbus-oracle.py",
                oracle,cart,String(observations),...ports.map(String)]);
            assert.deepEqual(decode(reference),{registers:f.expected,response:f.response},"mGBA "+label);
            console.log("mGBA matches: "+label);
        }
        run(process.execPath,["tools/recompiler.js",cart,"320","--profile","tools/profile-empty.json",
            "--java-dir",gen,"--no-cartridge","--audit",path.join(d,"report.json")]);
        fs.unlinkSync(cart);
        run(java,["-XX:-UsePerfData","-Xmx320m","-XX:ActiveProcessorCount=1",
            "-m","jdk.compiler/com.sun.tools.javac.Main","-source","8","-target","8","-d",classes,
            ...sources(gen),...sources(path.join(root,"java/src/com/gba2apk/game")),p]);
        const actual=decode(run(java,["-XX:-UsePerfData","-Xmx120m","-cp",classes,
            "com.gba2apk.game.EepromPageReadback",String(bits),String(f.page)]));
        assert.deepEqual(actual,{registers:f.expected,response:f.response},label);
        if(mutant)mutants++;
        else cases++;
    }
    console.log(`PASS ${cases} detached EEPROM cases and ${mutants} one-bit request controls: ${(cases+mutants)*2*responseWords} exact serial and guard halfwords; stock and detached Java vs independent bytes.`);
} finally { fs.rmSync(tmp,{recursive:true,force:true}); }
