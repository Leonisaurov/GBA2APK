"use strict";
// A32 ADD/SUB PC,PC,Rm retains both the architectural PC operand and the
// live predicate. Only the exact downstream ARM dispatch key is inferred.
// Usage: node tools/tests/arm-pc-shifted-local-offset.js [trusted-mgba-libretro.so]
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
    path=require("node:path"),{execFileSync}=require("node:child_process");
const root=path.resolve(__dirname,"../.."),java=process.env.JAVA_HOME?
    path.join(process.env.JAVA_HOME,"bin/java"):"java";
assert(process.argv.length<=3);
const oracle=process.argv[2]&&fs.realpathSync(process.argv[2]);
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-arm-pc-local-")),
      base=0x08000000,marker=0x7c592ab1,sink=0x02000414;
const layouts=[{entry:0x0c0,target:0x130,reg:5,sub:false,kind:0,amount:2},
               {entry:0x148,target:0x0f4,reg:9,sub:true,kind:1,amount:2}];
const run=(bin,args)=>execFileSync(bin,args,{cwd:root,timeout:90000,maxBuffer:4<<20,encoding:"utf8",
    stdio:["ignore","pipe","pipe"]});
const sourceFiles=d=>fs.readdirSync(d).filter(n=>n.endsWith(".java")).map(n=>path.join(d,n));
function encode(value){
    for(let r=0;r<16;r++){
        const x=((value<<(2*r))|(value>>>((32-2*r)&31)))>>>0;
        if(x<256)return r<<8|x;
    }
    throw Error("fixture immediate out of range: "+value.toString(16));
}
function fixture(layout,v){
    const {entry,reg}=layout,signed=v==="asr-signed",sub=signed?!layout.sub:layout.sub,
          conditional=v==="eq-true"||v==="eq-false",
          take=v!=="eq-false",rom=Buffer.alloc(0x40100,255),
          w=(a,n)=>rom.writeUInt32LE(n>>>0,a),branch=(p,t,cc=14)=>(cc<<28)|0xa000000|(((t-p-8)>>2)&0xffffff);
    w(0,branch(0,entry));rom[0xb2]=0x96;
    let p=entry;
    const add=n=>{w(p,n);p+=4;};
    add(0xe321f0df);add(0xe3a00000);add(take?0xe3500000:0xe3500001);
    if(v==="alternate-entry")add(branch(p,p+8,0)); // Direct entry to ADD/SUB without the producer.
    const producer=p;
    const site=producer+(v==="overwrite"?8:4),target=signed?site+8+(sub?128:-128):layout.target,
          dist=Math.abs(target-(site+8));
    assert(signed||(target<site+8)===sub);
    const kind=v==="rrx"||v==="ror"?3:v==="asr"||signed?2:v==="misaligned"||v==="unshifted"?0:layout.kind,
          amount=signed?24:v==="rrx"||v==="misaligned"||v==="unshifted"?0:layout.amount;
    const operand=signed?0x80000000:kind===0?(v==="misaligned"?dist+2:dist>>amount):amount?dist<<amount:dist;
    add((v==="predicated-producer"?0x03a00000:v==="flag-setting-producer"?0xe3b00000:0xe3a00000)|
        (reg<<12)|encode(operand));
    if(v==="overwrite")add(0xe1a00000|(reg<<12));
    const cc=conditional?0:v==="nv"?15:14,source=v==="unknown-register"?11:reg;
    const shift=v==="register-shift"?0x110:(amount<<7)|(kind<<5);
    add((cc<<28)|(sub?0x004ff000:0x008ff000)|(v==="restore-spsr"?0x00100000:0)|shift|source);
    const write=(at,word)=>{
        w(at,0xe59f1008);w(at+4,0xe59f2008);
        w(at+8,0xe5821000);w(at+12,branch(at+12,at+12));w(at+16,word);w(at+20,sink);
    };
    write(p,0x6e5a19cf);write(target,marker);
    return {rom,entry:base+entry,producer:base+producer,site:base+site,target:base+target,cc,
        reg,operand,kind,amount,offset:signed?0xffffff80:dist,
        status:(take?0x60000000:0x80000000)|0x1f,value:take?marker:0x6e5a19cf};
}
const javaProbe=`
package com.gba2apk.game;
final class PcShiftedProbe {
    public static void main(String[] args){
        int key=Integer.parseInt(args[0],16), status=Integer.parseUnsignedInt(args[1],16),
            reg=Integer.parseInt(args[2]), operand=Integer.parseUnsignedInt(args[3],16),
            expected=Integer.parseInt(args[4],16);
        Game g=new Game(new byte[0]);
        if(!Program.NO_CARTRIDGE)throw new AssertionError("detach fixture");
        String error="";
        try{g.stepLogicFrame(400000);}catch(IllegalStateException ex){error=ex.getMessage();}
        if(!error.isEmpty())throw new AssertionError("unexpected dispatch: "+error);
        if(g.rw(0x02000414)!=expected)throw new AssertionError("marker mismatch");
        if((g.CPSR&0xf000003f)!=status||g.R[reg]!=operand)throw new AssertionError("CPU status/index");
        if(Program.run(g,key|1)!=0)throw new AssertionError("wrong ISA was admitted");
        System.out.println("matched indexed PC state");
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
info=Game(b"synthetic-arm-pc-local.gba",C.addressof(buf),len(rom),None)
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




const supported=["al","eq-true","eq-false","asr","asr-signed","ror","unshifted"];
const excluded=["rrx","register-shift","restore-spsr","nv","misaligned","unknown-register","alternate-entry",
    "overwrite","predicated-producer","flag-setting-producer","extra-profile"];
try{
    const probe=path.join(tmp,"PcShiftedProbe.java"),tree=d=>Object.fromEntries(fs.readdirSync(d).sort()
        .map(n=>[n,fs.readFileSync(path.join(d,n))]));
    fs.writeFileSync(probe,javaProbe);
    for(const layout of layouts)for(const v of [...supported,...excluded]){
        const f=fixture(layout,v),label=layout.entry.toString(16)+"/"+v,d=path.join(tmp,label.replace("/","-"));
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
        if(!supported.includes(v)){
            assert.deepEqual(audited.armPcShiftedOffsets?.sites??[],[],label+" refused proof");
            assert(!Object.values(tree(gen)).some(x=>x.includes(`case 0x${f.target.toString(16)}:`)),
                label+" no dispatch key");
            continue;
        }
        const site={site:f.site,producer:f.producer,condition:f.cc,target:f.target,operand:f.operand,
            offset:f.offset,kind:f.kind,amount:f.amount,emitted:true,...(f.cc===14?{}:{fallthrough:f.site+4})};
        assert.deepEqual(audited.armPcShiftedOffsets?.sites,[site],label+" exact candidate");
        emit(64,path.join(d,"plain"),null);
        assert.deepEqual(tree(gen),tree(path.join(d,"plain")),label+" audit-neutral Java");
        const cap=path.join(d,"cap.json");
        emit(1,path.join(d,"cap"),cap);
        const capped=JSON.parse(fs.readFileSync(cap,"utf8"));
        assert.deepEqual(capped.armPcShiftedOffsets?.sites,[{...site,emitted:false}],label+" exact capped site");
        const edges=capped.coverage.missingRoutes.examples.filter(r=>r.from===f.entry&&r.site===f.site&&
            r.reason==="budget-truncated").map(r=>({kind:r.kind,condition:r.condition,target:r.target}));
        assert.deepEqual(edges,[{kind:"arm-pc-shifted-offset",condition:f.cc,target:f.target},
            ...(f.cc===14?[]:[{kind:"predicated-fallthrough",condition:f.cc^1,target:f.site+4}])],label+" exact capped edges");
        const hex=x=>(x>>>0).toString(16).padStart(8,"0");
        if(oracle)assert.equal(run("python3",["-c",pythonOracle,oracle,cart]).trim(),
            [f.value,f.status].map(hex).join(" "),label+" mGBA status/write");
        fs.unlinkSync(cart);
        fs.mkdirSync(classes);
        run(java,["-Xmx300m","-XX:ActiveProcessorCount=2","-m","jdk.compiler/com.sun.tools.javac.Main","-source","8",
            "-target","8","-d",classes,...sourceFiles(gen),...sourceFiles(path.join(root,"java/src/com/gba2apk/game")),probe]);
        assert.equal(run(java,["-Xmx100m","-cp",classes,"com.gba2apk.game.PcShiftedProbe",
            hex(f.target),hex(f.status),String(f.reg),hex(f.operand),hex(f.value)]).trim(),"matched indexed PC state");
    }
    console.log("ARM indexed PC: 14 detached taken/bypass checks and 22 declined proofs"+
        (oracle?"; mGBA matches marker and NZCV/mode in all 14 accepted fixtures.":"."));
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
