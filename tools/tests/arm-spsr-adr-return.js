"use strict";
// The return instruction's semantics remain in Game. These fixtures check
// reference CPU state and whether the known next block is emitted in its ISA.
// Usage: node tools/tests/arm-spsr-adr-return.js [trusted-mgba-libretro.so]
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
    path=require("node:path"),{execFileSync}=require("node:child_process");
const root=path.resolve(__dirname,"../.."),java=process.env.JAVA_HOME?
    path.join(process.env.JAVA_HOME,"bin/java"):"java";
assert(process.argv.length<=3);
const oracle=process.argv[2]&&fs.realpathSync(process.argv[2]);
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-spsr-adr-")),
      base=0x08000000,marker=0x7c592ab1,sink=0x02000414;
const layouts=[{entry:0x0c0,target:0x114,reg:4,fields:0xf},
               {entry:0x148,target:0x0f4,reg:9,fields:1}];
const run=(bin,args)=>execFileSync(bin,args,{cwd:root,timeout:90000,maxBuffer:4<<20,encoding:"utf8",
    stdio:["ignore","pipe","pipe"]});
const sourceFiles=d=>fs.readdirSync(d).filter(n=>n.endsWith(".java")).map(n=>path.join(d,n));
function fixture(layout,thumb,v){
    const {entry,reg,fields}=layout;
    const tgt=layout.target+(thumb&&layout.reg===9?2:0);
    // A value's bit zero is deliberately not a reliable hint of the ISA.
    // The even Thumb target and aligned ARM target both use SPSR.T.
    const raw=tgt+(thumb?(layout.reg===9?1:0):v==="misaligned-arm"?2:0);
    const mode=thumb||v==="ordinary-mov"?0x3f:0x1f;
    const rom=Buffer.alloc(0x40100,255),w=(a,n)=>rom.writeUInt32LE(n>>>0,a),
          h=(a,n)=>rom.writeUInt16LE(n,a),
          b=(p,t,cc=14)=>(cc<<28)|0x0a000000|(((t-p-8)>>2)&0xffffff),
          msr=(imm,mask=fields)=>0xe360f000|(mask<<16)|(layout.reg===9?0x100|(imm<<2):imm);
    w(0,b(0,entry));rom[0xb2]=0x96;
    let p=entry;
    const add=n=>{w(p,n);p+=4;};
    add(0xe321f0d3); // Switch to a mode with an SPSR (SVC), keep IRQ/FIQ disabled.
    add(0xe3a00000); add(0xe3500000); // Known live Z and C distinguish saved state.
    if(v==="alternate-entry")add(b(p,p+8,0)); // BEQ to ADR without executing MSR.
    const psr=p;
    add(v==="unknown-status"?0xe1a00000:
        v==="predicated-status"?(msr(mode)&0x0fffffff):
        v==="unknown-status-field"?msr(mode,8):
        v==="invalid-mode"?msr(mode&32):msr(mode));
    if(v==="overwritten-status")add(0xe161f000); // MSR SPSR_c,r0, no immutable T proof.
    const adr=p,disp=raw-(adr+8);
    assert(Math.abs(disp)<256);
    let makeAddress=(disp>=0?0xe28f0000:0xe24f0000)|(reg<<12)|Math.abs(disp);
    if(v==="predicated-address")makeAddress&=0x0fffffff;
    add(makeAddress);
    if(v==="overwritten-address")add(0xe1a00000|(reg<<12)); // MOV Rd,r0
    const ret=p;
    add((v==="predicated-movs"?0x01b0f000:v==="ordinary-mov"?0xe1a0f000:0xe1b0f000)|reg);
    add(b(p,p));
    const expectedThumb=thumb&&v!=="ordinary-mov";
    if(expectedThumb){
        const pool=(tgt+22)&~3;
        const ldr=(a,d,ptr)=>h(a,0x4800|(d<<8)|((ptr-((a+4)&~3))>>2));
        ldr(tgt,1,pool);ldr(tgt+2,2,pool+4);
        h(tgt+4,0x6011);h(tgt+6,0xe7fe);
        w(pool,marker);w(pool+4,sink);
    }else{
        const dst=tgt&~3;
        w(dst,0xe59f1008);w(dst+4,0xe59f2008);w(dst+8,0xe5821000);w(dst+12,b(dst+12,dst+12));
        w(dst+16,marker);w(dst+20,sink);
    }
    return {rom,entry:base+entry,psr:base+psr,adr:base+adr,ret:base+ret,address:base+raw,
        key:base+(expectedThumb?(tgt|1):(tgt&~3)),reg,
        status:expectedThumb?0x3f:v==="ordinary-mov"?0x60000013:0x1f,control:mode};
}
const javaProbe=`
package com.gba2apk.game;
final class SpsrReturnProbe {
    public static void main(String[] args){
        int key=Integer.parseInt(args[0],16), status=Integer.parseInt(args[1],16),
            reg=Integer.parseInt(args[2]), address=Integer.parseInt(args[3],16);
        Game g=new Game(new byte[0]);
        if(!Program.NO_CARTRIDGE)throw new AssertionError("detach fixture");
        String error="";
        try{g.stepLogicFrame(400000);}catch(IllegalStateException ex){error=ex.getMessage();}
        if(!error.isEmpty())throw new AssertionError("unexpected dispatch: "+error);
        if(g.rw(0x02000414)!=0x7c592ab1)throw new AssertionError("marker mismatch");
        if((g.CPSR&0xf000003f)!=status||g.R[reg]!=address)throw new AssertionError("return status/address");
        // The test program never supplies the same address in the other ISA.
        if(Program.run(g,key^1)!=0)throw new AssertionError("wrong ISA was admitted");
        System.out.println("matched known successor");
    }
}
`;
const pythonOracle=String.raw`
import ctypes as C
from pathlib import Path
import struct
import sys

lib=C.CDLL(sys.argv[1])
def callback(name, result, args, f):
    holder=C.CFUNCTYPE(result,*args)(f)
    setter=getattr(lib,"retro_set_"+name)
    setter.argtypes=[type(holder)]
    setter(holder)
    return holder

callbacks=[
    callback("environment",C.c_bool,[C.c_uint,C.c_void_p],lambda cmd,p: cmd==10),
    callback("video_refresh",None,[C.c_void_p,C.c_uint,C.c_uint,C.c_size_t],lambda *a: None),
    callback("audio_sample",None,[C.c_int16,C.c_int16],lambda *a: None),
    callback("audio_sample_batch",C.c_size_t,[C.c_void_p,C.c_size_t],lambda p,n:n),
    callback("input_poll",None,[],lambda:None),
    callback("input_state",C.c_int16,[C.c_uint]*4,lambda *a:0),
]
class Game(C.Structure):
    _fields_=[("path",C.c_char_p),("data",C.c_void_p),("size",C.c_size_t),("meta",C.c_char_p)]
rom=Path(sys.argv[2]).read_bytes()
buf=C.create_string_buffer(rom)
info=Game(b"synthetic-spsr-return.gba",C.addressof(buf),len(rom),None)
lib.retro_load_game.argtypes=[C.POINTER(Game)]
lib.retro_load_game.restype=C.c_bool
lib.retro_serialize_size.restype=C.c_size_t
lib.retro_serialize.argtypes=[C.c_void_p,C.c_size_t]
lib.retro_serialize.restype=C.c_bool
lib.retro_init()
try:
    if not lib.retro_load_game(C.byref(info)):
        print("header-refused")
        raise SystemExit()
    try:
        for _ in range(4): lib.retro_run()
        state=C.create_string_buffer(lib.retro_serialize_size())
        if not lib.retro_serialize(state,len(state)): raise RuntimeError("state not serialized")
        if len(state)<0x61000 or struct.unpack_from("<I",state.raw,0)[0]!=0x0100000b:
            raise RuntimeError("unsupported mGBA GBA state layout")
        marker=struct.unpack_from("<I",state.raw,0x21414)[0]
        mode=struct.unpack_from("<I",state.raw,32+16*4)[0]&0xf000003f
        print(f"{marker:08x} {mode:08x}")
    finally:
        lib.retro_unload_game()
finally:
    lib.retro_deinit()
`;
const excluded=["unknown-status","predicated-status","unknown-status-field","invalid-mode","overwritten-status",
    "predicated-address","overwritten-address","predicated-movs","alternate-entry"];
try{
    const probe=path.join(tmp,"SpsrReturnProbe.java"),tree=d=>Object.fromEntries(fs.readdirSync(d).sort()
        .map(n=>[n,fs.readFileSync(path.join(d,n))]));
    fs.writeFileSync(probe,javaProbe);
    for(const layout of layouts)for(const thumb of [false,true])for(const v of ["valid",...excluded,
        ...(!thumb?["ordinary-mov","misaligned-arm"]:[])]){
        const f=fixture(layout,thumb,v),label=layout.entry.toString(16)+(thumb?"t/":"a/")+v,
              d=path.join(tmp,label.replace("/","-"));
        fs.mkdirSync(d);
        const cart=path.join(d,"fixture.gba"),report=path.join(d,"audit.json"),gen=path.join(d,"gen"),
              classes=path.join(d,"classes");
        fs.writeFileSync(cart,f.rom);
        const emit=(cap,out,audit)=>run(process.execPath,["tools/recompiler.js",cart,String(cap),"--profile",
            "tools/profile-empty.json","--java-dir",out,"--no-cartridge",...(audit?["--audit",audit]:[])]);
        emit(64,gen,report);
        const audited=JSON.parse(fs.readFileSync(report,"utf8"));
        if(v!=="valid")assert.deepEqual(audited.armSpsrAddressReturns?.sites??[],[],label+" no evidence");
        else{
            const site={site:f.ret,writer:f.psr,addressProducer:f.adr,control:f.control,target:f.key,
                mode:thumb?"Thumb":"ARM",emitted:true};
            assert.deepEqual(audited.armSpsrAddressReturns?.sites,[site],label+" single correct ISA proof");
            emit(64,path.join(d,"plain"),null);
            assert.deepEqual(tree(gen),tree(path.join(d,"plain")),label+" byte-identical Java with/without audit");
            const low=path.join(d,"cap.json");
            emit(1,path.join(d,"cap"),low);
            const capped=JSON.parse(fs.readFileSync(low,"utf8"));
            assert.deepEqual(capped.armSpsrAddressReturns?.sites,[{...site,emitted:false}],label+" recorded exact capped site");
            assert(capped.coverage.missingRoutes.examples.some(r=>r.from===f.entry&&r.site===f.ret&&r.target===f.key&&
                r.condition===14&&r.kind==="spsr-adr-return"&&r.reason==="budget-truncated"),label+" correct missing reason");
        }
        if(v!=="valid"&&v!=="ordinary-mov")continue;
        if(oracle)assert.equal(run("python3",["-c",pythonOracle,oracle,cart]).trim(),
            "7c592ab1 "+f.status.toString(16).padStart(8,"0"),label+" oracle marker/status");
        fs.unlinkSync(cart);
        fs.mkdirSync(classes);
        run(java,["-Xmx300m","-XX:ActiveProcessorCount=2","-m","jdk.compiler/com.sun.tools.javac.Main","-source","8",
            "-target","8","-d",classes,...sourceFiles(gen),...sourceFiles(path.join(root,"java/src/com/gba2apk/game")),probe]);
        const result=run(java,["-Xmx100m","-cp",classes,"com.gba2apk.game.SpsrReturnProbe",
            f.key.toString(16),f.status.toString(16),String(f.reg),f.address.toString(16)]).trim();
        console.log(label+": "+result);
    }
    console.log("SPSR-derived ARM/Thumb return: four detached runs, two ordinary controls, 38 declined proof cases"+
        (oracle?", six matched mGBA outcomes.":"."));
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
