"use strict";
// A copied register remains the original address and mode tag. Test both
// BX (interworks) and MOV PC (preserves ARM), and actual NZCV from MOV/MOVS.
// Usage: node tools/tests/arm-copied-adr-transfer.js [trusted-mgba-libretro.so]
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
    path=require("node:path"),{execFileSync}=require("node:child_process");
const root=path.resolve(__dirname,"../.."),java=process.env.JAVA_HOME?
    path.join(process.env.JAVA_HOME,"bin/java"):"java";
assert(process.argv.length<=3);
const oracle=process.argv[2]&&fs.realpathSync(process.argv[2]);
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-arm-copy-transfer-")),
      base=0x08000000,marker=0x7c592ab1,sink=0x02000414;
const layouts=[{entry:0x0c0,target:0x114,regs:[3,6],flags:false},
               {entry:0x148,target:0x0f4,regs:[9,4,7,5],flags:true}];
const run=(bin,args)=>execFileSync(bin,args,{cwd:root,timeout:90000,maxBuffer:4<<20,encoding:"utf8",
    stdio:["ignore","pipe","pipe"]});
const sourceFiles=d=>fs.readdirSync(d).filter(n=>n.endsWith(".java")).map(n=>path.join(d,n));
function fixture(layout,kind,v){
    const {entry,flags}=layout,thumb=kind==="bx-thumb",bx=kind!=="mov-arm";
    const regs=v==="longer-chain"?[3,4,6,7,10]:layout.regs,
        tgt=layout.target+(thumb&&flags?2:0),raw=tgt+Number(thumb)+(v==="misaligned"?2:0);
    const rom=Buffer.alloc(0x40100,255),w=(a,n)=>rom.writeUInt32LE(n>>>0,a),
          h=(a,n)=>rom.writeUInt16LE(n,a),
          b=(p,t,cc=14)=>(cc<<28)|0x0a000000|(((t-p-8)>>2)&0xffffff);
    w(0,b(0,entry));rom[0xb2]=0x96;
    let p=entry;
    const add=n=>{w(p,n);p+=4;};
    add(0xe321f0df);add(0xe1500000); // System ARM, known live Z+C.
    if(v==="alternate-entry")add(b(p,p+8,0)); // Bypass the original address producer via a local branch.
    const producer=p,disp=raw-(producer+8);
    assert(Math.abs(disp)<256);
    add(((disp>=0?0xe28f0000:0xe24f0000)|(regs[0]<<12)|Math.abs(disp))&
        (v==="predicated-producer"?0x0fffffff:0xffffffff));
    const copies=[];
    let reg=regs[0];
    if(v!=="direct")for(let i=1;i<regs.length;i++){
        const source=v==="unknown-source"&&i===1?12:v==="copy-of-pc"&&i===1?15:reg,dest=regs[i];
        copies.push(base+p);
        let w=(flags&&i===regs.length-1?0xe1b00000:0xe1a00000)|(dest<<12)|source;
        if(v==="shifted-copy"&&i===1)w|=1<<7;
        if(v==="immediate-copy"&&i===1)w=0xe3a00000|(dest<<12);
        if(v==="predicated-copy"&&i===1)w&=0x0fffffff;
        add(w);reg=dest;
    }
    if(v==="overwritten-address")add(0xe2800004|(reg<<16)|(reg<<12));
    const site=p;
    add(((bx?0xe12fff10:0xe1a0f000)|reg)&(v==="predicated-transfer"?0x0fffffff:0xffffffff));
    add(b(p,p)); // poison fallthrough
    if(thumb){
        const pool=(tgt+22)&~3;
        const ldr=(a,d,ptr)=>h(a,0x4800|(d<<8)|((ptr-((a+4)&~3))>>2));
        ldr(tgt,1,pool);ldr(tgt+2,2,pool+4);
        h(tgt+4,0x6011);h(tgt+6,0xe7fe);
        w(pool,marker);w(pool+4,sink);
    }else{
        w(tgt,0xe59f1008);w(tgt+4,0xe59f2008);w(tgt+8,0xe5821000);w(tgt+12,b(tgt+12,tgt+12));
        w(tgt+16,marker);w(tgt+20,sink);
    }
    return {rom,entry:base+entry,producer:base+producer,copies,site:base+site,address:base+raw,
        key:base+(thumb?(tgt|1):tgt),reg,status:(flags&&v!=="direct"?0x20000000:0x60000000)|(thumb?0x3f:0x1f)};
}
const javaProbe=`
package com.gba2apk.game;
final class CopiedTransferProbe {
    public static void main(String[] args){
        int key=Integer.parseInt(args[0],16), status=Integer.parseInt(args[1],16),
            reg=Integer.parseInt(args[2]), address=Integer.parseInt(args[3],16);
        Game g=new Game(new byte[0]);
        if(!Program.NO_CARTRIDGE)throw new AssertionError("detach fixture");
        String error="";
        try{g.stepLogicFrame(400000);}catch(IllegalStateException ex){error=ex.getMessage();}
        if(!error.isEmpty())throw new AssertionError("unexpected dispatch: "+error);
        if(g.rw(0x02000414)!=0x7c592ab1)throw new AssertionError("marker mismatch");
        if((g.CPSR&0xf000003f)!=status||g.R[reg]!=address)throw new AssertionError("CPU status/address");
        if(Program.run(g,(key&1)!=0?(key&~1):(key|1))!=0)throw new AssertionError("wrong ISA was admitted");
        System.out.println("matched register transfer");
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
info=Game(b"synthetic-arm-copy-transfer.gba",C.addressof(buf),len(rom),None)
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


const excluded=["predicated-producer","shifted-copy","predicated-copy","unknown-source","overwritten-address",
    "alternate-entry","copy-of-pc","longer-chain","extra-profile","immediate-copy"];
try{
    const probe=path.join(tmp,"CopiedTransferProbe.java"),tree=d=>Object.fromEntries(fs.readdirSync(d).sort()
        .map(n=>[n,fs.readFileSync(path.join(d,n))]));
    fs.writeFileSync(probe,javaProbe);
    for(const layout of layouts)for(const kind of ["bx-arm","bx-thumb","mov-arm"])for(const v of ["valid","direct",
        ...excluded,...(kind==="mov-arm"?["predicated-transfer"]:[]),...(kind==="bx-thumb"?[]:["misaligned"])]){
        const f=fixture(layout,kind,v),label=layout.entry.toString(16)+"-"+kind+"/"+v,d=path.join(tmp,label.replace("/","-"));
        fs.mkdirSync(d);
        const cart=path.join(d,"fixture.gba"),report=path.join(d,"audit.json"),gen=path.join(d,"gen"),
              classes=path.join(d,"classes");
        fs.writeFileSync(cart,f.rom);
        const profile=v==="extra-profile"?path.join(d,"custom.json"):"tools/profile-empty.json";
        if(v==="extra-profile")fs.writeFileSync(profile,JSON.stringify({seeds:[],relocations:[],observed:[]}));
        const emit=(cap,out,audit)=>run(process.execPath,["tools/recompiler.js",cart,String(cap),"--profile",profile,
            "--java-dir",out,"--no-cartridge",...(audit?["--audit",audit]:[])]);
        emit(64,gen,report);
        const audited=JSON.parse(fs.readFileSync(report,"utf8"));
        if(v!=="valid"){
            assert.deepEqual(audited.armCopiedAddressTransfers?.sites??[],[],label+" no copy-proof");
            if(v!=="direct"){
                const dispatch=`case 0x${f.key.toString(16)}:`;
                assert(!Object.values(tree(gen)).some(bytes=>bytes.includes(dispatch)),
                    label+" rejected proof must not make the target executable");
            }
        }else{
            const site={site:f.site,producer:f.producer,copies:f.copies,raw:f.address,target:f.key,
                transfer:kind==="mov-arm"?"MOV PC":"BX",mode:kind==="bx-thumb"?"Thumb":"ARM",emitted:true};
            assert.deepEqual(audited.armCopiedAddressTransfers?.sites,[site],label+" exact copies, transfer and mode");
            emit(64,path.join(d,"plain"),null);
            assert.deepEqual(tree(gen),tree(path.join(d,"plain")),label+" audit-neutral Java output");
            const low=path.join(d,"cap.json");
            emit(1,path.join(d,"cap"),low);
            const capped=JSON.parse(fs.readFileSync(low,"utf8"));
            assert.deepEqual(capped.armCopiedAddressTransfers?.sites,[{...site,emitted:false}],label+" exact capped target");
            assert(capped.coverage.missingRoutes.examples.some(r=>r.from===f.entry&&r.site===f.site&&r.target===f.key&&
                r.condition===14&&r.kind==="arm-copied-adr-transfer"&&r.reason==="budget-truncated"),label+" correct cap reason");
        }
        if(v!=="valid"&&v!=="direct")continue;
        const hex=x=>x.toString(16).padStart(8,"0");
        if(oracle)assert.equal(run("python3",["-c",pythonOracle,oracle,cart]).trim(),
            [marker,f.status].map(hex).join(" "),label+" mGBA status/write");
        fs.unlinkSync(cart);
        fs.mkdirSync(classes);
        run(java,["-Xmx300m","-XX:ActiveProcessorCount=2","-m","jdk.compiler/com.sun.tools.javac.Main","-source","8",
            "-target","8","-d",classes,...sourceFiles(gen),...sourceFiles(path.join(root,"java/src/com/gba2apk/game")),probe]);
        const result=run(java,["-Xmx100m","-cp",classes,"com.gba2apk.game.CopiedTransferProbe",
            hex(f.key),hex(f.status),String(f.reg),hex(f.address)]).trim();
        console.log(label+": "+result);
    }
    console.log("ARM copied ADR: six detached transfers, six direct controls, 66 declined proofs"+
        (oracle?"; mGBA matches marker and NZCV/mode on 12 cases.":"."));
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
