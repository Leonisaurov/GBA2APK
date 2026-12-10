"use strict";
// Bounded reconciliation of predication before an unsupported p14 CDP.
// The taken route is a refusal, not undefined-vector emulation.
// Usage: node tools/tests/arm-predicated-undefined.js [trusted-mgba-libretro.so]
const assert=require("node:assert/strict"), fs=require("node:fs"), os=require("node:os"),
      path=require("node:path"), {execFileSync}=require("node:child_process");
const root=path.resolve(__dirname,"../.."), java=process.env.JAVA_HOME?
      path.join(process.env.JAVA_HOME,"bin/java"):"java";
assert(process.argv.length<=3,"expected at most one trusted local mGBA libretro core");
const oracle=process.argv[2]&&fs.realpathSync(process.argv[2]);
const temp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-cdp-predicate-"));
const marker=0x7c592ab1, cartBase=0x08000000, sink=0x02000414;
const cases=[
    {name:"eq-false",operand:1,opcode:0x0e000e00,guard:true,javaWrites:true,oracleWrites:true},
    {name:"eq-true",operand:0,opcode:0x0e000e00,guard:true,javaWrites:false,oracleWrites:false},
    {name:"ne-false",operand:0,opcode:0x1e97aeed,guard:true,javaWrites:true,oracleWrites:true},
    {name:"ne-true",operand:1,opcode:0x1e97aeed,guard:true,javaWrites:false,oracleWrites:false},
    {name:"al-true",operand:1,opcode:0xee000e00,javaWrites:false,oracleWrites:false},
    {name:"other-coprocessor",operand:1,opcode:0x0e000d00,javaWrites:false,oracleWrites:true},
    {name:"p14-mcr",operand:1,opcode:0x0e000e10,javaWrites:false,oracleWrites:true},
    {name:"branch-to-later-block",operand:1,opcode:0x0e000e00,hopped:true,javaWrites:false,oracleWrites:true},
    {name:"reset-bl",operand:1,opcode:0x0e000e00,linked:true,javaWrites:false,oracleRejectRom:true},
    {name:"unproved-prefix",operand:1,opcode:0x0e000e00,regPrefix:true,javaWrites:false,oracleWrites:true},
    {name:"custom-profile",operand:1,opcode:0x0e000e00,extraProfile:true,javaWrites:false,oracleWrites:true},
    {name:"nv-blx",operand:1,opcode:0xfa000009,javaWrites:true,oracleWrites:true},
    {name:"valid",operand:1,opcode:0xe1a00000,javaWrites:true,oracleWrites:true}
];
const run=(program,args)=>execFileSync(program,args,
    {cwd:root,timeout:90000,maxBuffer:4<<20,encoding:"utf8",stdio:["ignore","pipe","pipe"]});
const sources=d=>fs.readdirSync(d).filter(n=>n.endsWith(".java")).map(n=>path.join(d,n));
function fixture(entry,test){
    const rom=Buffer.alloc(0x40100,255);
    const w=(a,v)=>rom.writeUInt32LE(v>>>0,a),
          branch=(p,t)=>0xea000000|(((t-p-8)>>2)&0xffffff);
    w(0,branch(0,entry)|(test.linked?0x01000000:0));rom[0xb2]=0x96;
    if(test.hopped){w(entry,branch(entry,entry+0x80));entry+=0x80;}
    w(entry,0xe3b00000|test.operand);       // MOVS r0,#0 sets Z; #1 clears it.
    if(test.regPrefix){w(entry+4,0xe1b00000);entry+=4;} // MOVS r0,r0 is not an immediate proof.
    w(entry+4,test.opcode);                // CDP p14,0,c0,c0,c0,0 (no coprocessor on GBA).
    w(entry+8,0xe59f100c);                // LDR r1,[pc,#12] -> marker literal.
    w(entry+12,0xe59f200c);               // LDR r2,[pc,#12] -> EWRAM destination.
    w(entry+16,0xe5821000);               // The continuation must be executed to store.
    w(entry+20,0xe3a01000);               // Clear marker from the architectural register.
    w(entry+24,branch(entry+24,entry+24));
    w(entry+28,marker);w(entry+32,sink);
    w(entry+48,branch(entry+48,entry+48));  // Poison loop for an incorrect BLX-immediate decoder.
    return rom;
}
const javaProbe=`
package com.gba2apk.game;
public final class PredicatedUndefinedProbe {
    public static void main(String[] args){
        Game g=new Game(new byte[0]);
        if(!Program.NO_CARTRIDGE)throw new AssertionError("expected detached code");
        String reason="";
        try{g.stepLogicFrame(400000);}catch(IllegalStateException ex){reason=ex.getMessage();}
        boolean writes=args[0].equals("true");
        int expected=writes?0x7c592ab1:0;
        if(g.rw(0x02000414)!=expected)throw new AssertionError("unexpected continuation");
        if(writes?!reason.isEmpty():!reason.startsWith(args[1]))
            throw new AssertionError("unexpected refusal: "+reason);
        if(writes&&args[3].equals("true")){
            Game exact=new Game(new byte[0]);
            int spent=Program.run(exact,Program.ENTRY);
            if(spent!=3||exact.R[15]!=Program.ENTRY+8||exact.rw(0x02000414)!=0)
                throw new AssertionError("separate fallthrough dispatch and ordinary A32 slot cost");
            if(Program.run(exact,exact.R[15])==0||exact.rw(0x02000414)!=expected)
                throw new AssertionError("missing continuation access");
        }
        if((g.CPSR&31)!=31)throw new AssertionError("JVM must not claim UNDEF-vector emulation");
        if(((g.CPSR>>>30)&1)!=Integer.parseInt(args[2]))throw new AssertionError("MOVS predicate setup");
        System.out.printf("%08x %s%n",g.rw(0x02000414),writes?"continued":"refused");
    }
}
`;
// mGBA save-state 0x0100000b only, layout from include/mgba/internal/gba/serialize.h.
// The EWRAM base is 0x21000 (fixed 0x61000-byte GBA state minus 0x40000 EWRAM bytes).
// Read the exact target, not a substring that could match CPU or bus latches.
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
info=Game(b"synthetic-predicated-cdp.gba",C.addressof(buf),len(rom),None)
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
        mode=struct.unpack_from("<I",state.raw,32+16*4)[0]&31
        print(f"{marker:08x} {mode:02x}")
    finally:
        lib.retro_unload_game()
finally:
    lib.retro_deinit()
`;
try{
    const probe=path.join(temp,"PredicatedUndefinedProbe.java");
    fs.writeFileSync(probe,javaProbe);
    for(const entry of [0xc0,0x148])for(const test of cases){
        const name=entry.toString(16)+"/"+test.name,d=path.join(temp,entry.toString(16)+"-"+test.name);
        fs.mkdirSync(d);
        const cart=path.join(d,"fixture.gba"),gen=path.join(d,"gen"),report=path.join(d,"audit.json"),
              classes=path.join(d,"classes");
        fs.mkdirSync(classes);
        fs.writeFileSync(cart,fixture(entry,test));
        const profile=test.extraProfile?path.join(d,"custom.json"):"tools/profile-empty.json";
        if(test.extraProfile)fs.writeFileSync(profile,JSON.stringify({seeds:[],relocations:[],observed:[]}));
        const emit=(cap,out,audit)=>run(process.execPath,["tools/recompiler.js",cart,String(cap),"--profile",profile,
            "--java-dir",out,"--no-cartridge",...(audit?["--audit",audit]:[])]);
        emit(64,gen,report);
        const a=JSON.parse(fs.readFileSync(report,"utf8")), body=cartBase+entry+(test.hopped?0x80:0),
              site=body+(test.regPrefix?8:4), refused=!test.guard&&!test.javaWrites,
              diagnostic={block:body,site,condition:test.opcode>>>28,family:"arm.cdp-p14",
                          reason:"predicate-true-unsupported"};
        assert.equal(a.findings.rejectedDecoderTargets,refused?1:0,name+" audit refusal count");
        assert.equal(a.coverage.missingRoutes.examples.some(r=>r.target===site&&r.reason==="decoder-rejected"),
            refused,name+" exact audit refusal site");
        assert.equal(a.examples.unloweredSites.some(r=>r.site===site),refused||test.guard===true,
            name+" taken unsupported remains reported");
        if(test.guard){
            assert.deepEqual(a.examples.unloweredSites,[diagnostic]);
            const plain=path.join(d,"plain");
            emit(64,plain,null);
            const tree=p=>Object.fromEntries(fs.readdirSync(p).map(f=>[f,fs.readFileSync(path.join(p,f))]));
            assert.deepEqual(tree(gen),tree(plain),name+" auditing may not enable or alter production lowering");
            const cap=path.join(d,"cap.json");
            emit(1,path.join(d,"cap"),cap);
            const c=JSON.parse(fs.readFileSync(cap,"utf8"));
            assert.deepEqual(c.examples.unloweredSites,[diagnostic]);
            assert(c.coverage.missingRoutes.examples.some(r=>r.from===body&&r.site===site&&r.target===site+4&&
                r.kind==="predicated-fallthrough"&&r.condition===((test.opcode>>>28)^1)&&r.reason==="budget-truncated"),
                name+" typed false-only continuation when block budget is exhausted");
        }
        let expectedOracle="";
        if(oracle){
            expectedOracle=test.oracleRejectRom?"header-refused":test.oracleWrites?"7c592ab1 1f":"00000000 1b";
            assert.equal(run("python3",["-c",pythonOracle,oracle,cart]).trim(),expectedOracle,name+" mGBA state");
        }
        fs.unlinkSync(cart);
        run(java,["-Xmx300m","-XX:ActiveProcessorCount=2","-m","jdk.compiler/com.sun.tools.javac.Main",
            "-source","8","-target","8","-d",classes,...sources(gen),...sources(path.join(root,"java/src/com/gba2apk/game")),probe]);
        const result=run(java,["-Xmx100m","-cp",classes,"com.gba2apk.game.PredicatedUndefinedProbe",
            String(test.javaWrites),test.guard?"CDP p14 no disponible en 0x"+site.toString(16)+" ":
                "instruction PC="+body.toString(16)+" ",String(1-test.operand),String(!!test.guard)]).trim();
        assert.equal(result,test.javaWrites?"7c592ab1 continued":"00000000 refused",name+" detached result");
        console.log(`${name}: ${result}${oracle?", mGBA "+expectedOracle:""}`);
    }
    console.log("Scoped A32 reset: 4 false-predicate continuations and 4 taken refusals, plus 18 exclusion/"+
        "normal/NV controls. No UNDEF-vector emulation"+(oracle?"; mGBA differential recorded.":"."));
}finally{fs.rmSync(temp,{recursive:true,force:true});}
