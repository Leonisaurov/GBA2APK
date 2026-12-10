"use strict";
// The return instruction's semantics remain in Game. These fixtures check
// reference CPU state and whether the known next block is emitted in its ISA.
// Usage: node tools/tests/arm-spsr-ldm-stack-return.js [trusted-mgba-libretro.so]
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
    path=require("node:path"),{execFileSync}=require("node:child_process");
const root=path.resolve(__dirname,"../.."),java=process.env.JAVA_HOME?
    path.join(process.env.JAVA_HOME,"bin/java"):"java";
assert(process.argv.length<=3);
const oracle=process.argv[2]&&fs.realpathSync(process.argv[2]);
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-spsr-ldm-")),
      base=0x08000000,marker=0x7c592ab1,sink=0x02000414;
const layouts=[{entry:0x0c0,target:0x114,reg:4,stack:0x02000000,op:0x402,list:0x8000,owner:0x13,bank:3},
               {entry:0x148,target:0x0f4,reg:9,stack:0x03000000,op:0x403,list:0xc001,owner:0x12,bank:2}];
const run=(bin,args)=>execFileSync(bin,args,{cwd:root,timeout:90000,maxBuffer:4<<20,encoding:"utf8",
    stdio:["ignore","pipe","pipe"]});
const sourceFiles=d=>fs.readdirSync(d).filter(n=>n.endsWith(".java")).map(n=>path.join(d,n));
function fixture(layout,thumb,v){
    const {entry,reg,list,owner,bank}=layout;
    const tgt=layout.target+(thumb&&reg===9?2:0),raw=tgt+(thumb&&reg===9?1:0);
    const mutable=v==="alias-write"||v==="overwrite-slot",poison=tgt+0x28;
    const mode=thumb?0x3f:0x1f,slot=reg===4?0:8,step=slot+4;
    const rom=Buffer.alloc(0x40100,255),w=(a,n)=>rom.writeUInt32LE(n>>>0,a),
          h=(a,n)=>rom.writeUInt16LE(n,a),
          b=(p,t,cc=14)=>(cc<<28)|0x0a000000|(((t-p-8)>>2)&0xffffff);
    w(0,b(0,entry));rom[0xb2]=0x96;
    let p=entry;
    const add=n=>{w(p,n);p+=4;};
    add(0xe321f0df); // System SP is deliberately distinct from the exception's SP.
    add(0xe3a0d403);add(0xe28dd050);
    add(0xe3a00000);add(0xe3500000); // Keep live Z/C distinct from saved flags.
    if(v==="mmio-prefix"){
        add(0xe3a0a404);add(0xe58a00d4); // A DMA3 setup write is outside this reset proof.
    }
    if(v==="alternate-entry")add(b(p,p+12,0)); // Enter at ADR, skipping bank and SP setup.
    const begin=p;
    add(0xe321f000|(v==="unmasked"?0x80:0xc0)|owner);
    const stack= v==="mirrored-stack"?0x02040000:layout.stack;
    add(v==="unknown-stack"?0xe1a0d00b:0xe3a0d000|(v==="mirrored-stack"?0x781:layout.op));
    const adr=p,disp=raw-(adr+8);
    assert(Math.abs(disp)<256);
    add((disp>=0?0xe28f0000:0xe24f0000)|(reg<<12)|Math.abs(disp));
    const store=p;
    add((v==="writeback-store"?0xe5ad0000:v==="wrong-base"?0xe58c0000:
         v==="predicated-store"?0x058d0000:0xe58d0000)|(reg<<12)|(v==="wrong-slot"?slot^4:slot));
    if(mutable){
        const changed=poison-(p+8);
        assert(Math.abs(changed)<256);
        add((changed>=0?0xe28f0000:0xe24f0000)|Math.abs(changed)); // ADR r0, alternate legal target.
    }
    if(v==="alias-write"){
        // Stack physical word reopened through EWRAM/IWRAM mirror, after its known write.
        add(0xe3a0b000|(reg===4?0x781:0x7c1)); // 0x02040000 or 0x03040000
        add(0xe58b0000|slot);
    }
    if(v==="overwrite-slot")add(0xe58d0000|slot);
    if(v==="mutated-stack")add(0xe28dd004);
    const psr=p;
    add((v==="unknown-status"?0xe161f000:v==="no-control-status"?0xe368f000:0xe36ff000)|
        (v==="unknown-status"?0:mode));
    const ret=p;
    add((v==="predicated-return"?0x08fd0000:v==="base-in-list"?0xe8fd2000:
        v==="non-s-return"?0xe8bd0000:v==="other-base-return"?0xe8fc0000:0xe8fd0000)|list);
    add(b(p,p));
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
    if(mutable){
        if(thumb)h(poison,0xe7fe);else w(poison,b(poison,poison));
    }
    return {rom,entry:base+entry,begin:base+begin,psr:base+psr,adr:base+adr,store:base+store,ret:base+ret,
        address:base+(mutable?poison:raw),key:base+(thumb?((mutable?poison:tgt)|1):(mutable?poison:tgt)),
        reg,stack,owner,bank,step,slot,
        status:mode,control:mode};
}
const javaProbe=`
package com.gba2apk.game;
final class SpsrStackProbe {
    public static void main(String[] args){
        boolean unresolved=args[0].equals("unresolved");
        int key=Integer.parseInt(args[1],16), status=Integer.parseInt(args[2],16),
            raw=Integer.parseInt(args[3],16), slot=Integer.parseInt(args[4],16),
            owner=Integer.parseInt(args[5],16), writeback=Integer.parseInt(args[6],16);
        Game g=new Game(new byte[0]);
        if(!Program.NO_CARTRIDGE)throw new AssertionError("detach fixture");
        String error="";
        try{g.stepLogicFrame(400000);}catch(IllegalStateException ex){error=ex.getMessage();}
        if(unresolved?!error.startsWith("bloque sin traducir PC="+Integer.toHexString(key&~1)+" "):
           !error.isEmpty())throw new AssertionError("unexpected dispatch: "+error);
        if(g.rw(0x02000414)!=(unresolved?0:0x7c592ab1)||g.rw(slot)!=raw)throw new AssertionError("memory");
        if((g.CPSR&0xf000003f)!=status||g.R[13]!=0x03000050)throw new AssertionError("restored CPSR/SP");
        if(Program.run(g,(key&1)!=0?(key&~1):(key|1))!=0)throw new AssertionError("wrong ISA was admitted");
        g.psr(owner);
        if(g.R[13]!=writeback)throw new AssertionError("old bank SP writeback");
        System.out.println(unresolved?"no speculative LDM^ dispatch":"matched known LDM^ successor");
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
info=Game(b"synthetic-spsr-ldm.gba",C.addressof(buf),len(rom),None)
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
        stack=struct.unpack_from("<I",state.raw,32+13*4)[0]
        bank,slot=int(sys.argv[3]),int(sys.argv[4],16)
        old_sp=struct.unpack_from("<I",state.raw,32+80+(bank*7)*4)[0]
        region=0x21000 if (slot>>24)==2 else 0x19000
        stored=struct.unpack_from("<I",state.raw,region+(slot&0x00ffffff))[0]
        print(f"{marker:08x} {mode:08x} {stack:08x} {old_sp:08x} {stored:08x}")
    finally:
        lib.retro_unload_game()
finally:
    lib.retro_deinit()
`;


const excluded=["unknown-stack","mirrored-stack","unmasked","mmio-prefix","writeback-store","wrong-base","wrong-slot",
    "predicated-store","alias-write","overwrite-slot","mutated-stack","unknown-status","no-control-status",
    "predicated-return","base-in-list","non-s-return","other-base-return","alternate-entry"];
try{
    const probe=path.join(tmp,"SpsrStackProbe.java"),tree=d=>Object.fromEntries(fs.readdirSync(d).sort()
        .map(n=>[n,fs.readFileSync(path.join(d,n))]));
    fs.writeFileSync(probe,javaProbe);
    for(const layout of layouts)for(const thumb of [false,true])for(const v of ["valid",...excluded]){
        const f=fixture(layout,thumb,v),label=layout.entry.toString(16)+(thumb?"t/":"a/")+v,d=path.join(tmp,label.replace("/","-"));
        fs.mkdirSync(d);
        const cart=path.join(d,"fixture.gba"),report=path.join(d,"audit.json"),gen=path.join(d,"gen"),
              classes=path.join(d,"classes");
        fs.writeFileSync(cart,f.rom);
        const emit=(cap,out,audit)=>run(process.execPath,["tools/recompiler.js",cart,String(cap),"--profile",
            "tools/profile-empty.json","--java-dir",out,"--no-cartridge",...(audit?["--audit",audit]:[])]);
        emit(64,gen,report);
        const audited=JSON.parse(fs.readFileSync(report,"utf8"));
        if(v!=="valid")assert.deepEqual(audited.armSpsrStackReturns?.sites??[],[],label+" no stack proof");
        else{
            const site={site:f.ret,writer:f.psr,addressProducer:f.adr,store:f.store,stack:f.stack,
                slot:f.stack+f.slot,control:f.control,target:f.key,mode:thumb?"Thumb":"ARM",emitted:true};
            assert.deepEqual(audited.armSpsrStackReturns?.sites,[site],label+" selected exact slot and ISA");
            emit(64,path.join(d,"plain"),null);
            assert.deepEqual(tree(gen),tree(path.join(d,"plain")),label+" audit-neutral Java output");
            const low=path.join(d,"cap.json");
            emit(1,path.join(d,"cap"),low);
            const capped=JSON.parse(fs.readFileSync(low,"utf8"));
            assert.deepEqual(capped.armSpsrStackReturns?.sites,[{...site,emitted:false}],label+" exact capped target");
            assert(capped.coverage.missingRoutes.examples.some(r=>r.from===f.entry&&r.site===f.ret&&r.target===f.key&&
                r.condition===14&&r.kind==="spsr-ldm-stack-return"&&r.reason==="budget-truncated"),label+" correct cap reason");
        }
        const mutation=v==="alias-write"||v==="overwrite-slot";
        if(v!=="valid"&&!mutation)continue;
        const hex=x=>x.toString(16).padStart(8,"0");
        if(oracle)assert.equal(run("python3",["-c",pythonOracle,oracle,cart,String(f.bank),hex(f.stack+f.slot)]).trim(),
            [mutation?0:marker,f.status,0x03000050,f.stack+f.step,f.address].map(hex).join(" "),label+" mGBA marker/frame");
        fs.unlinkSync(cart);
        fs.mkdirSync(classes);
        run(java,["-Xmx300m","-XX:ActiveProcessorCount=2","-m","jdk.compiler/com.sun.tools.javac.Main","-source","8",
            "-target","8","-d",classes,...sourceFiles(gen),...sourceFiles(path.join(root,"java/src/com/gba2apk/game")),probe]);
        const result=run(java,["-Xmx100m","-cp",classes,"com.gba2apk.game.SpsrStackProbe",
            mutation?"unresolved":"fixed", ...[f.key,f.status,f.address,f.stack+f.slot,f.owner,f.stack+f.step].map(hex)]).trim();
        console.log(label+": "+result);
    }
    console.log("Canonical LDM^ reset stack: four exact detached runs, 72 proof refusals including eight real mutations"+
        (oracle?"; mGBA agrees on marker, stack word, CPSR and both SP banks in those 12 cases.":"."));
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
